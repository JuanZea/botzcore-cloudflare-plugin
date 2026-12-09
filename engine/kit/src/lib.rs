//! The contract between botzcore's engine and the part a plugin has on a machine: a program of the plugin's own,
//! which the engine starts beside itself and keeps running while its person has the plugin on.
//!
//! All there is to it: the engine writes the program one line of JSON for each thing the plugin's part for the page
//! says to it, `{"id":1,"said":…}`, and the program writes back one line with the same number and what it answers.
//! What is said either way is the plugin's own, and the engine reads none of it. Whatever else the program does
//! is its own too: it is kept from nothing.
//!
//! What the engine tells it of itself is in its environment: which plugin it is (`BOTZCORE_PLUGIN`), a folder
//! that is its own on that machine (`BOTZCORE_PLUGIN_FOLDER`), and where botzcore is (`BOTZCORE_AT`).

use std::{
    env,
    io::{self, BufRead, Write},
    path::PathBuf,
};

pub use serde_json::{Value, json};

/// A folder that is the plugin's own on this machine, for what it keeps there.
pub fn folder() -> PathBuf {
    env::var_os("BOTZCORE_PLUGIN_FOLDER").map_or_else(env::temp_dir, PathBuf::from)
}

/// Where botzcore is, as the engine of this machine asks it: `https://botzcore.com`.
pub fn botzcore() -> String {
    env::var("BOTZCORE_AT").unwrap_or_default().trim_end_matches('/').to_owned()
}

/// Answers what it is told for as long as the engine keeps it running: each thing with what `answer` gives for it,
/// one after another. Comes back once the engine lets go of it.
pub fn serve(mut answer: impl FnMut(Value) -> Value) {
    let (told, mut answered) = (io::stdin().lock(), io::stdout().lock());
    for line in told.lines() {
        let Ok(line) = line else { return };
        // What is nothing said to it is let pass.
        let Ok(Value::Object(mut asked)) = serde_json::from_str(&line) else { continue };
        let Some(id) = asked.remove("id") else { continue };
        let line = json!({ "id": id, "said": answer(asked.remove("said").unwrap_or_default()) });
        if writeln!(answered, "{line}").and_then(|()| answered.flush()).is_err() {
            return;
        }
    }
}
