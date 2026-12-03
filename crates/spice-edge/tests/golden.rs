//! The golden fixtures shared with `@usespice/transport-frames`: the same frames must read the same way, and the
//! same calls must get the same replies, in both languages.

use anyhow::anyhow;
use serde::Deserialize;
use serde_json::{Value, json};
use spice_edge::{Edge, EdgeError, EdgeServer, Frame, NoArgs, SenderId, Trust, frames_of};

const FRAMES: &str = include_str!("../../../packages/transport-frames/fixtures/frames.json");
const EXCHANGES: &str = include_str!("../../../packages/transport-frames/fixtures/exchanges.json");

fn fixture(text: &str) -> Value {
    serde_json::from_str(text).unwrap_or(Value::Null)
}

fn cases<'a>(fixtures: &'a Value, key: &str) -> &'a [Value] {
    fixtures[key]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
}

#[test]
fn valid_frames_read_and_write_back_the_same() {
    let fixtures = fixture(FRAMES);
    let valid = cases(&fixtures, "valid");
    assert!(!valid.is_empty());
    for case in valid {
        let name = &case["name"];
        let frame: Frame = serde_json::from_value(case["json"].clone())
            .unwrap_or_else(|error| panic!("{name}: {error}"));
        if case["payload"] == "absent" {
            assert!(
                matches!(frame, Frame::Call { p: Value::Null, .. }),
                "{name}"
            );
            continue;
        }
        let expected = if case["canonical"].is_null() {
            &case["json"]
        } else {
            &case["canonical"]
        };
        assert_eq!(
            &serde_json::to_value(&frame).unwrap_or_default(),
            expected,
            "{name}"
        );
    }
}

#[test]
fn invalid_frames_are_refused() {
    let fixtures = fixture(FRAMES);
    for case in cases(&fixtures, "invalid") {
        assert!(
            serde_json::from_value::<Frame>(case["json"].clone()).is_err(),
            "{} should not read as a frame",
            case["name"]
        );
    }
}

#[test]
fn batches_keep_their_good_frames() {
    let fixtures = fixture(FRAMES);
    for case in cases(&fixtures, "batches") {
        assert_eq!(
            Some(frames_of(case["json"].clone()).len() as u64),
            case["frames"].as_u64(),
            "{}",
            case["name"]
        );
    }
}

#[derive(Deserialize)]
struct FindArgs {
    id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RowsArgs {
    session_id: String,
    start: f64,
    #[allow(dead_code)]
    held: Option<Vec<String>>,
}

/// The `notes` edge as the fixture describes it (`fixtures/exchanges.json`, `about`).
fn notes() -> anyhow::Result<EdgeServer> {
    let mut server = EdgeServer::new();
    server.serve(
        Edge::new("notes", Trust::open("fixture"))
            .method("count", |_: NoArgs, _| async { Ok::<_, EdgeError>(3) })
            .guarded(
                "find",
                Trust::require(
                    |sender| sender.as_str() == "trusted",
                    "only trusted windows may read notes",
                ),
                |args: FindArgs, _| async move {
                    Ok::<_, EdgeError>((args.id != "missing").then(|| format!("note {}", args.id)))
                },
            )
            .method("rows", |args: RowsArgs, _| async move {
                match args.session_id.as_str() {
                    "boom" => Err(anyhow!("rows exploded").into()),
                    "typed" => Err(EdgeError::fail("notes/locked", "the session is locked")),
                    session => Ok(vec![format!("{session}@{}", args.start)]),
                }
            }),
    )?;
    Ok(server)
}

#[tokio::test]
async fn calls_get_the_replies_the_typescript_server_gives() -> anyhow::Result<()> {
    let server = notes()?;
    let fixtures = fixture(EXCHANGES);
    let exchanges = cases(&fixtures, "exchanges");
    assert!(!exchanges.is_empty());
    for case in exchanges {
        let name = &case["name"];
        let Ok(Frame::Call { id, ch, p }) = serde_json::from_value(case["call"].clone()) else {
            panic!("{name}: the fixture's call is not a call frame");
        };
        let sender = SenderId::new(case["sender"].as_str().unwrap_or("trusted"));
        let reply =
            serde_json::to_value(server.dispatch(&sender, id, &ch, p).await).unwrap_or_default();
        if case["failure"].is_null() {
            assert_eq!(reply, case["reply"], "{name}");
            continue;
        }
        assert_eq!(reply["k"], json!("reply"), "{name}");
        assert_eq!(reply["ok"], json!(true), "{name}");
        assert_eq!(
            reply["v"]["failure"]["code"], case["failure"]["code"],
            "{name}"
        );
        let detail = reply["v"]["failure"]["detail"].as_str().unwrap_or_default();
        let prefix = case["failure"]["detailPrefix"].as_str().unwrap_or_default();
        assert!(
            detail.starts_with(prefix),
            "{name}: {detail:?} should start with {prefix:?}"
        );
    }
    Ok(())
}
