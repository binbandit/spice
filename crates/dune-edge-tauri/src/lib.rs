//! Serves Dune RPC edges to Tauri webviews.
//!
//! Each webview connects once (`plugin:dune|connect`) with a `Channel`; calls arrive through
//! `plugin:dune|post`, a batch of call frames per invoke; replies and events go back on that one channel, in
//! order, so a `watch` reply always lands before the pushes after it. Queued frames are batched into one
//! channel message. The webview side is `@dune/transport-tauri`.
//!
//! ```
//! use dune_edge::{Edge, EdgeError, EdgeServer, NoArgs, Trust};
//! use tauri::{Runtime, plugin::TauriPlugin};
//!
//! /// Register with `tauri::Builder::default().plugin(edges())`.
//! fn edges<R: Runtime>() -> TauriPlugin<R> {
//!     dune_edge_tauri::init(|_app, _hub| {
//!         let mut server = EdgeServer::new();
//!         server.serve(
//!             Edge::new("notes", Trust::open("only this app's windows reach the core"))
//!                 .method("count", |_: NoArgs, _call| async { Ok::<_, EdgeError>(3) }),
//!         )?;
//!         Ok::<_, dune_edge::ServeError>(server)
//!     })
//! }
//! ```
//!
//! The app's capability must grant `dune:default` to the webviews that may call edges. Leave it off webviews
//! that show untrusted content, such as a browser tab.

pub mod brand;
mod sink;

use std::sync::Arc;

use dune_edge::{EdgeServer, Frame, Hub, SenderId};
use serde::{Serialize, Serializer};
use tauri::{
    AppHandle, Manager, RunEvent, Runtime, State, Webview, WindowEvent,
    ipc::{Channel, InvokeResponseBody},
    plugin::{Builder, TauriPlugin},
};

use crate::sink::ChannelSink;

/// The plugin's state: the server answering calls and the hub reaching every connected webview.
pub struct Dune {
    server: Arc<EdgeServer>,
    hub: Arc<Hub>,
}

impl Dune {
    /// Where events go: `hub.emit(&event)` reaches every connected webview.
    pub fn hub(&self) -> &Arc<Hub> {
        &self.hub
    }

    /// The server, e.g. to answer a call that arrives some other way.
    pub fn server(&self) -> &Arc<EdgeServer> {
        &self.server
    }
}

/// Reaches the plugin's state from an app, window or webview handle.
pub trait DuneExt<R: Runtime> {
    /// The plugin's state, once its setup has run.
    fn dune(&self) -> Option<&Dune>;
}

impl<R: Runtime, M: Manager<R>> DuneExt<R> for M {
    fn dune(&self) -> Option<&Dune> {
        self.try_state::<Dune>().map(|state| state.inner())
    }
}

/// Why a command was refused.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// `post` carried something other than call frames.
    #[error("post takes call frames only")]
    NotACall,
}

// Tauri hands command errors to JavaScript serialized; a string is what the TS transport rejects with.
impl Serialize for Error {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

/// The plugin. `build` runs during app setup with the app handle and the hub (for edges that emit) and
/// returns the server to use.
pub fn init<R, F, E>(build: F) -> TauriPlugin<R>
where
    R: Runtime,
    F: FnOnce(&AppHandle<R>, Arc<Hub>) -> Result<EdgeServer, E> + Send + 'static,
    E: Into<Box<dyn std::error::Error>>,
{
    Builder::new(brand::PLUGIN_NAME)
        .invoke_handler(tauri::generate_handler![connect, post])
        .setup(move |app, _api| {
            let hub = Arc::new(Hub::default());
            let server = build(app, Arc::clone(&hub)).map_err(Into::into)?;
            app.manage(Dune {
                server: Arc::new(server),
                hub,
            });
            Ok(())
        })
        .on_event(|app, event| {
            if let RunEvent::WindowEvent {
                label,
                event: WindowEvent::Destroyed,
                ..
            } = event
                && let Some(dune) = app.dune()
            {
                dune.hub.disconnect(&SenderId::new(label.as_str()));
            }
        })
        .build()
}

fn sender<R: Runtime>(webview: &Webview<R>) -> SenderId {
    SenderId::new(webview.label())
}

/// Registers the webview's channel; a reloaded webview reconnects and replaces its old one.
#[tauri::command]
async fn connect<R: Runtime>(
    webview: Webview<R>,
    port: Channel<InvokeResponseBody>,
    dune: State<'_, Dune>,
) -> Result<(), Error> {
    dune.hub
        .connect(sender(&webview), Arc::new(ChannelSink::spawn(port)));
    Ok(())
}

/// Takes the call frames a webview queued in one task and returns at once. Each call runs on its own and its
/// reply goes to the webview's channel as soon as it is ready.
#[tauri::command]
async fn post<R: Runtime>(
    webview: Webview<R>,
    frames: Vec<Frame>,
    dune: State<'_, Dune>,
) -> Result<(), Error> {
    if !frames
        .iter()
        .all(|frame| matches!(frame, Frame::Call { .. }))
    {
        return Err(Error::NotACall);
    }
    let sender = sender(&webview);
    for frame in frames {
        let Frame::Call { id, ch, p } = frame else {
            continue;
        };
        let sender = sender.clone();
        let server = Arc::clone(&dune.server);
        let hub = Arc::clone(&dune.hub);
        tauri::async_runtime::spawn(async move {
            let reply = server.dispatch(&sender, id, &ch, p).await;
            // Only fails when the webview is gone, and then nobody is waiting for the reply.
            let _ = hub.send(&sender, &reply);
        });
    }
    Ok(())
}
