//! Regression (review phase 2, B1): a failing send must not disconnect a window that reconnected meanwhile.
//! A webview that reloads while its old channel is failing registers a new sink under the same id.

use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use anyhow::anyhow;
use spice_edge::{Event, FrameSink, Hub, SenderId};

#[derive(serde::Serialize)]
struct Tick;

impl Event for Tick {
    const EDGE: &'static str = "system";
    const NAME: &'static str = "tick";
}

#[derive(Default)]
struct Fresh(Mutex<Vec<String>>);

impl Fresh {
    fn received(&self) -> usize {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).len()
    }
}

impl FrameSink for Fresh {
    fn send(&self, frame: String) -> anyhow::Result<()> {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(frame);
        Ok(())
    }
}

/// The old webview's sink: while its frame is in flight the window reloads and reconnects, then the send fails.
struct Stale {
    hub: Arc<OnceLock<Arc<Hub>>>,
    fresh: Arc<Fresh>,
}

impl FrameSink for Stale {
    fn send(&self, _frame: String) -> anyhow::Result<()> {
        let hub = self.hub.get().ok_or_else(|| anyhow!("no hub"))?;
        hub.connect(SenderId::new("main"), self.fresh.clone());
        Err(anyhow!("the webview is gone"))
    }
}

#[test]
fn a_failed_old_sink_does_not_disconnect_the_new_one() -> anyhow::Result<()> {
    let cell = Arc::new(OnceLock::new());
    let hub = Arc::new(Hub::default());
    cell.set(hub.clone())
        .map_err(|_| anyhow!("hub already set"))?;
    let fresh = Arc::new(Fresh::default());
    hub.connect(
        SenderId::new("main"),
        Arc::new(Stale {
            hub: cell,
            fresh: fresh.clone(),
        }),
    );

    assert_eq!(hub.emit(&Tick)?, 0);
    // The reloaded window is connected, so the next event reaches it.
    assert_eq!(hub.emit(&Tick)?, 1);
    assert_eq!(fresh.received(), 1);
    Ok(())
}

#[test]
fn a_failed_sink_that_is_still_current_is_dropped() -> anyhow::Result<()> {
    struct Gone;
    impl FrameSink for Gone {
        fn send(&self, _frame: String) -> anyhow::Result<()> {
            Err(anyhow!("the webview is gone"))
        }
    }
    let hub = Hub::default();
    hub.connect(SenderId::new("main"), Arc::new(Gone));
    assert_eq!(hub.emit(&Tick)?, 0);
    assert!(
        !hub.disconnect(&SenderId::new("main")),
        "the failed sink should already be gone"
    );
    Ok(())
}
