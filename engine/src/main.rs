//! This plugin's part on a machine: putting a person's stores in a Cloudflare account of their own, with a token of
//! that account that they hand over for the purpose. Two: the program that runs their bases (data.ts), and a bucket of
//! R2 for their files, with a token of that bucket alone that the engines ask it as S3 with, and a rule that takes
//! away what was set aside there after a while. Done from one of their machines, and not from the page, because
//! Cloudflare's API does not answer a browser.
//!
//! The token handed over is used for this and for nothing else, and is not kept here: the program keeps it, in that
//! account, to put each newer one of itself in place. What is answered is where each store answers and what it is
//! asked with, which the plugin's part for the page has botzcore write down (ui.ts): nothing of what is in them is
//! read here.
//!
//! The program it puts there is the one this plugin publishes, beside its plugin.json, and only where it is the one
//! that plugin.json says. Nothing of it is signed: it is trusted as the plugin is.

use std::{thread::sleep, time::Duration};

use botzcore_plugin::{Value, json};
use sha2::{Digest, Sha256};

const API: &str = "https://api.cloudflare.com/client/v4";

/// What the program is called in the account it is put in.
const SCRIPT: &str = "botzcore-data";

/// What the bucket of R2 the files are kept in is called, in that same account (installing.ts).
const BUCKET: &str = "botzcore-data";

/// What the token the engines ask that bucket with is called in the account: one at a time, the last one made.
const FILES_TOKEN: &str = "botzcore-data-files";

/// What a token may do that lets it read, write and list what is in a bucket, and nothing else (Cloudflare's own name).
const BUCKET_ITEMS: &str = "Workers R2 Storage Bucket Item Write";

/// For how long what was set aside in the bucket (`swept/`) is kept before it is gone for good, in seconds: as the
/// engines keep it on a machine (botzcore, engine/src/attached, `SWEPT`).
const SWEPT: u64 = 30 * 24 * 60 * 60;

/// Where this plugin is published (its latest release): its plugin.json, and beside it the program (installing.ts).
const PUBLISHED: &str = "https://github.com/JuanZea/botzcore-cloudflare-plugin/releases/latest/download";

const LOGGED: &str = "El motivo quedó en el registro del motor de esa máquina.";

/// Why a store was not put there.
enum Stopped {
    /// In words for the person.
    Refused(String),
    /// The token does not tell which account it is of: the person is to name the account, and nothing failed.
    Unsure(String),
}

fn refused<Done>(said: impl Into<String>) -> Result<Done, Stopped> {
    Err(Stopped::Refused(said.into()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// What a token of Cloudflare's looks like, as far as can be told without asking: letters, digits, dashes, and long.
fn is_token(token: &str) -> bool {
    (30..=200).contains(&token.len()) && token.bytes().all(|letter| letter.is_ascii_alphanumeric() || letter == b'-' || letter == b'_')
}

/// What an account of Cloudflare's is told by: thirty-two hexadecimal digits.
fn is_account(account: &str) -> bool {
    account.len() == 32 && account.bytes().all(|letter| letter.is_ascii_digit() || (b'a'..=b'f').contains(&letter))
}

fn agent() -> ureq::Agent {
    // What Cloudflare answers is read whatever it was: its refusals say why.
    ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(60))).http_status_as_error(false).build().into()
}

/// Asks something of Cloudflare's API with a token, and gives what it answered whatever it was.
fn cloudflare(agent: &ureq::Agent, token: &str, method: &str, path: &str, body: Option<(&str, &[u8])>) -> Value {
    let url = format!("{API}{path}");
    let bearer = format!("Bearer {token}");
    let answered = match (method, body) {
        ("GET", _) => agent.get(&url).header("authorization", &bearer).call(),
        ("PUT", Some((kind, bytes))) => agent.put(&url).header("authorization", &bearer).header("content-type", kind).send(bytes),
        (_, Some((kind, bytes))) => agent.post(&url).header("authorization", &bearer).header("content-type", kind).send(bytes),
        (_, None) => agent.post(&url).header("authorization", &bearer).send_empty(),
    };
    let nothing = |said: String| json!({ "success": false, "errors": [{ "message": said }] });
    match answered {
        Ok(mut answered) => {
            let status = answered.status();
            match answered.body_mut().read_json::<Value>() {
                Ok(answer) if answer.get("success").is_some() => answer,
                _ => nothing(format!("Cloudflare answered {status} with nothing that can be read.")),
            }
        }
        Err(wrong) => nothing(format!("Cloudflare could not be asked: {wrong}")),
    }
}

fn went(answer: &Value) -> bool {
    answer["success"] == true
}

/// Why Cloudflare said no, in its own words.
fn refusal(answer: &Value) -> String {
    let said: Vec<&str> = answer["errors"].as_array().into_iter().flatten().filter_map(|error| error["message"].as_str()).collect();
    if said.is_empty() { "no reason given".into() } else { said.join(" ") }
}

/// The account a token is of: the one named or, when it sees only one, that one.
fn account_of(agent: &ureq::Agent, token: &str, named: Option<&str>) -> Result<String, Stopped> {
    if let Some(named) = named {
        return Ok(named.to_owned());
    }
    let seen = cloudflare(agent, token, "GET", "/accounts?per_page=50", None);
    let accounts: Vec<(&str, &str)> = match went(&seen) {
        true => seen["result"].as_array().into_iter().flatten().filter_map(|one| Some((one["id"].as_str()?, one["name"].as_str().unwrap_or("")))).collect(),
        false => Vec::new(),
    };
    if let [(id, _)] = accounts[..] {
        return Ok(id.to_owned());
    }
    // A token that is no good and one that may not say whose it is are turned away alike here: which it was is told
    // once the account is named, by what Cloudflare says to the next thing asked.
    if !went(&seen) {
        eprintln!("cloudflare: Cloudflare did not say which account the token is of: {}", refusal(&seen));
    }
    Err(Stopped::Unsure(match accounts.is_empty() {
        true => "Cloudflare no dice de qué cuenta es ese token. Comprueba que lo copiaste entero; si está bien, indica el ID de tu cuenta y vuelve a intentarlo.".into(),
        false => format!(
            "Tu token ve varias cuentas ({}). Indica el ID de la que quieres usar.",
            accounts.iter().map(|(_, name)| *name).collect::<Vec<_>>().join(", ")
        ),
    }))
}

// What Cloudflare answers with when it is the token it will not take, rather than what was asked with it.
const TURNED_AWAY: [i64; 5] = [6003, 6111, 9106, 9109, 10000];

/// The name the account's programs answer under at workers.dev, which Cloudflare gives it once.
fn subdomain_of(agent: &ureq::Agent, token: &str, account: &str) -> Result<String, Stopped> {
    let found = cloudflare(agent, token, "GET", &format!("/accounts/{account}/workers/subdomain"), None);
    if let (true, Some(subdomain)) = (went(&found), found["result"]["subdomain"].as_str()) {
        return Ok(subdomain.to_owned());
    }
    eprintln!("cloudflare: the account has no workers.dev name: {}", refusal(&found));
    // The first thing asked of the account: a token that is no good for it is found out here.
    let turned = found["errors"].as_array().into_iter().flatten().any(|error| error["code"].as_i64().is_some_and(|code| TURNED_AWAY.contains(&code)));
    refused(match turned {
        true => "Cloudflare no acepta ese token para esa cuenta. Comprueba que lo copiaste entero, que es de esa cuenta y que tiene el permiso «Workers Scripts · Edit».",
        false => "Tu cuenta de Cloudflare aún no tiene nombre en workers.dev, o el token no puede leerlo. Abre «Workers y Pages» una vez en su panel para que te lo asigne, y vuelve a intentarlo.",
    })
}

/// The program published now: only the one its plugin.json says.
fn handed(agent: &ureq::Agent) -> Result<Vec<u8>, Stopped> {
    let fetch = |name: &str| -> Option<Vec<u8>> {
        let mut answered = agent.get(format!("{PUBLISHED}/{name}")).call().ok()?;
        if !answered.status().is_success() {
            return None;
        }
        answered.body_mut().with_config().limit(8 * 1024 * 1024).read_to_vec().ok()
    };
    let (Some(program), Some(described)) = (fetch("data.mjs"), fetch("plugin.json")) else {
        eprintln!("cloudflare: the program to put there could not be fetched from {PUBLISHED}");
        return refused(format!("Esa máquina no pudo bajar el programa que tiene que montar. {LOGGED}"));
    };
    let described: Value = String::from_utf8_lossy(&described).parse().unwrap_or_default();
    if described["files"]["data.mjs"].as_str() != Some(hex(&Sha256::digest(&program)).as_str()) {
        eprintln!("cloudflare: what came as the program to put there is not the one its plugin.json says");
        return refused(format!("Lo que llegó como programa que montar no es el que dice el plugin, y no se montó. {LOGGED}"));
    }
    Ok(program)
}

/// What the program is put in place with, and what it is told of itself.
struct Placed<'a> {
    account: &'a str,
    token: &'a str,
    secret: &'a str,
    botzcore: &'a str,
    /// What tells this program apart from any other (its SHA-256).
    program: &'a str,
}

/// Puts the program in the account, in place of whichever was there. The first time it is told to make the class of
/// Durable Objects its bases are, whose SQLite is theirs from then on and is not made again.
fn put(agent: &ureq::Agent, bytes: &[u8], placed: &Placed, first: bool) -> Value {
    let mut metadata = json!({
        "main_module": "data.mjs",
        "compatibility_date": "2026-10-01",
        "bindings": [
            { "type": "durable_object_namespace", "name": "DATA", "class_name": "Base" },
            { "type": "secret_text", "name": "BOTZCORE_SECRET", "text": placed.secret },
            { "type": "secret_text", "name": "CLOUDFLARE_API_TOKEN", "text": placed.token },
            { "type": "plain_text", "name": "ACCOUNT", "text": placed.account },
            { "type": "plain_text", "name": "BOTZCORE", "text": placed.botzcore },
            { "type": "plain_text", "name": "PROGRAM", "text": placed.program }
        ]
    });
    if first {
        metadata["migrations"] = json!({ "new_tag": "v1", "new_sqlite_classes": ["Base"] });
    }
    // A form of two parts, written out by hand: what is said of the program, and the program.
    let mut mark = [0u8; 16];
    let _ = getrandom::fill(&mut mark);
    let boundary = format!("botzcore-{}", hex(&mark));
    let mut form = Vec::with_capacity(bytes.len() + 2048);
    form.extend(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"metadata\"; filename=\"blob\"\r\nContent-Type: application/json\r\n\r\n{metadata}\r\n").bytes());
    form.extend(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"data.mjs\"; filename=\"data.mjs\"\r\nContent-Type: application/javascript+module\r\n\r\n").bytes());
    form.extend(bytes);
    form.extend(format!("\r\n--{boundary}--\r\n").bytes());
    let path = format!("/accounts/{}/workers/scripts/{SCRIPT}", placed.account);
    cloudflare(agent, placed.token, "PUT", &path, Some((&format!("multipart/form-data; boundary={boundary}"), &form)))
}

/// What Cloudflare answers with where the account has not had R2 turned on, which only its person can do.
const R2_OFF: i64 = 10042;

/// Has the bucket the files are kept in be there: the one there is, which an earlier connection made, or a new one;
/// with the rule that takes away for good what was set aside in it a while ago. Nothing of what is in it is read.
fn bucket(agent: &ureq::Agent, token: &str, account: &str) -> Result<(), Stopped> {
    let path = format!("/accounts/{account}/r2/buckets");
    let there = went(&cloudflare(agent, token, "GET", &format!("{path}/{BUCKET}"), None));
    let made = match there {
        true => json!({ "success": true }),
        false => cloudflare(agent, token, "POST", &path, Some(("application/json", format!(r#"{{"name":"{BUCKET}"}}"#).as_bytes()))),
    };
    if went(&made) {
        let rule = json!({ "rules": [{
            "id": "swept",
            "enabled": true,
            "conditions": { "prefix": "swept/" },
            "deleteObjectsTransition": { "condition": { "type": "Age", "maxAge": SWEPT } }
        }] });
        let ruled = cloudflare(agent, token, "PUT", &format!("{path}/{BUCKET}/lifecycle"), Some(("application/json", rule.to_string().as_bytes())));
        if went(&ruled) {
            return Ok(());
        }
        eprintln!("cloudflare: Cloudflare did not take the rule that takes away what was set aside: {}", refusal(&ruled));
        return refused(format!("Cloudflare no dejó poner en el depósito de los archivos la regla que borra lo apartado. Comprueba que el token tiene el permiso «Workers R2 Storage · Edit». {LOGGED}"));
    }
    eprintln!("cloudflare: Cloudflare did not make the bucket the store keeps files in: {}", refusal(&made));
    let off = made["errors"].as_array().into_iter().flatten().any(|error| error["code"].as_i64() == Some(R2_OFF));
    refused(match off {
        true => "Tu cuenta de Cloudflare no tiene R2 activado, que es donde se guardan los archivos. Actívalo una vez en su panel, en «R2» (pide una tarjeta aunque no se pague), y vuelve a intentarlo.".to_owned(),
        false => format!("Cloudflare no dejó crear en R2 el depósito de los archivos. Comprueba que el token tiene el permiso «Workers R2 Storage · Edit» y que R2 está activado en tu cuenta. {LOGGED}"),
    })
}

/// A token of the account that may read, write and list what is in the bucket and nothing else, made anew in place
/// of any made before: said as S3 asks with one (Cloudflare's own way), its id as the key and what its value comes
/// to (SHA-256) as the secret.
fn files_token(agent: &ureq::Agent, token: &str, account: &str) -> Result<(String, String), Stopped> {
    let mut group = None;
    for page in 1..=10 {
        let listed = cloudflare(agent, token, "GET", &format!("/accounts/{account}/tokens/permission_groups?page={page}&per_page=100"), None);
        let all = listed["result"].as_array().cloned().unwrap_or_default();
        group = all.iter().find(|one| one["name"] == BUCKET_ITEMS).and_then(|one| one["id"].as_str()).map(str::to_owned);
        if group.is_some() || all.is_empty() || !went(&listed) {
            if !went(&listed) {
                eprintln!("cloudflare: the kinds of token could not be read: {}", refusal(&listed));
            }
            break;
        }
    }
    let Some(group) = group else {
        return refused(format!("Cloudflare no dejó hacer el token de los archivos. Comprueba que el token tiene el permiso «Account API Tokens · Edit». {LOGGED}"));
    };
    // One made by an earlier connection is let go of: it would only be one more that can read their files.
    let before = cloudflare(agent, token, "GET", &format!("/accounts/{account}/tokens?per_page=100"), None);
    for old in before["result"].as_array().into_iter().flatten().filter(|one| one["name"] == FILES_TOKEN) {
        if let Some(id) = old["id"].as_str() {
            let _ = cloudflare(agent, token, "DELETE", &format!("/accounts/{account}/tokens/{id}"), None);
        }
    }
    let resource = format!("com.cloudflare.edge.r2.bucket.{account}_default_{BUCKET}");
    let asked = json!({ "name": FILES_TOKEN, "policies": [{ "effect": "allow", "permission_groups": [{ "id": group }], "resources": { resource: "*" } }] });
    let made = cloudflare(agent, token, "POST", &format!("/accounts/{account}/tokens"), Some(("application/json", asked.to_string().as_bytes())));
    match (went(&made), made["result"]["id"].as_str(), made["result"]["value"].as_str()) {
        (true, Some(id), Some(value)) => Ok((id.to_owned(), hex(&Sha256::digest(value.as_bytes())))),
        _ => {
            eprintln!("cloudflare: Cloudflare did not make the token of the files: {}", refusal(&made));
            refused(format!("Cloudflare no dejó hacer el token de los archivos. Comprueba que el token tiene el permiso «Account API Tokens · Edit». {LOGGED}"))
        }
    }
}

/// Takes away a program of an earlier kind that is there under the same name: what kept a person's data before
/// their stores were each of one kind, whose bases are of a class this one does not have. What it kept is gone with
/// it, as its person was told before connecting.
fn earlier(agent: &ureq::Agent, token: &str, account: &str) {
    let path = format!("/accounts/{account}/workers/scripts/{SCRIPT}");
    let settings = cloudflare(agent, token, "GET", &format!("{path}/settings"), None);
    let bound = settings["result"]["bindings"].as_array().cloned().unwrap_or_default();
    if bound.iter().any(|one| one["type"] == "durable_object_namespace" && one["class_name"] != "Base") {
        let gone = cloudflare(agent, token, "DELETE", &format!("{path}?force=true"), None);
        if !went(&gone) {
            eprintln!("cloudflare: the program of an earlier kind could not be taken away: {}", refusal(&gone));
        }
    }
}

/// Thirty-two bytes nobody could guess, as letters that go in an address.
fn secret() -> Result<String, Stopped> {
    let mut bytes = [0u8; 32];
    if getrandom::fill(&mut bytes).is_err() {
        return refused(format!("Esa máquina no pudo hacer la llave del programa. {LOGGED}"));
    }
    const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut written = String::new();
    for chunk in bytes.chunks(3) {
        let all = chunk.iter().enumerate().fold(0u32, |all, (at, byte)| all | (u32::from(*byte) << (16 - 8 * at)));
        for at in 0..=chunk.len() {
            written.push(LETTERS[(all >> (18 - 6 * at)) as usize & 63] as char);
        }
    }
    Ok(written)
}

/// Where a store answers and what it is asked with.
struct Store {
    url: String,
    secret: String,
}

/// Puts the stores in the account a token is of, and says of each where it answers and what it is asked with: that
/// of the bases, and that of the files.
fn install(token: &str, named: Option<&str>) -> Result<(Store, Store), Stopped> {
    let agent = agent();
    let botzcore = botzcore_plugin::botzcore();
    let account = account_of(&agent, token, named)?;
    let subdomain = subdomain_of(&agent, token, &account)?;
    let program = handed(&agent)?;
    bucket(&agent, token, &account)?;
    let (key, keyed) = files_token(&agent, token, &account)?;
    let files = Store { url: format!("https://{account}.r2.cloudflarestorage.com/{BUCKET}"), secret: json!({ "key": key, "secret": keyed, "region": "auto" }).to_string() };
    earlier(&agent, token, &account);
    let secret = secret()?;
    let told = hex(&Sha256::digest(&program));
    let placed = Placed { account: &account, token, secret: &secret, botzcore: &botzcore, program: &told };

    // The first time it is told to make its database; one that was there before has it already, and Cloudflare
    // says so by refusing to make it twice.
    let mut done = put(&agent, &program, &placed, true);
    if !went(&done) && refusal(&done).to_lowercase().contains("migration") {
        done = put(&agent, &program, &placed, false);
    }
    if !went(&done) {
        eprintln!("cloudflare: Cloudflare did not take the program: {}", refusal(&done));
        return refused(format!(
            "Cloudflare no dejó montar el programa en esa cuenta. Comprueba que copiaste el token entero, que es de esa cuenta y que tiene el permiso «Workers Scripts · Edit». {LOGGED}"
        ));
    }

    let opened = cloudflare(
        &agent,
        token,
        "POST",
        &format!("/accounts/{account}/workers/scripts/{SCRIPT}/subdomain"),
        Some(("application/json", br#"{"enabled":true,"previews_enabled":false}"#)),
    );
    if !went(&opened) {
        eprintln!("cloudflare: Cloudflare did not open the program to be asked: {}", refusal(&opened));
        return refused(format!("El programa quedó montado, pero Cloudflare no lo dejó accesible. {LOGGED}"));
    }

    // A program just put in place takes a moment to answer where it was put: it is waited for.
    let url = format!("https://{SCRIPT}.{subdomain}.workers.dev");
    for _ in 0..30 {
        let about = agent.get(format!("{url}/about")).header("authorization", format!("Bearer {secret}")).call();
        if let Ok(mut about) = about
            && about.status().is_success()
            && about.body_mut().read_json::<Value>().is_ok_and(|about| about["program"] == told.as_str())
        {
            return Ok((Store { url, secret }, files));
        }
        sleep(Duration::from_millis(1500));
    }
    refused("El programa quedó montado en tu Cloudflare, pero aún no responde. Vuelve a conectarlo en un minuto.")
}

/// What the plugin's part for the page says to this one, and what it is answered: where each store answers and what
/// it is asked with; or why not (`message`), or what is still to be said (`unsure`).
fn answer(said: Value) -> Value {
    if said["ask"] != "connect" {
        return json!({ "message": "Eso no es algo que este plugin haga en una máquina." });
    }
    let token = said["token"].as_str().unwrap_or("").trim();
    if !is_token(token) {
        return json!({ "message": "Eso no parece un token de Cloudflare." });
    }
    let account = said["account"].as_str().map(str::trim).filter(|account| !account.is_empty());
    if account.is_some_and(|account| !is_account(account)) {
        return json!({ "message": "El ID de una cuenta de Cloudflare son 32 letras y números." });
    }
    match install(token, account) {
        Ok((bases, files)) => json!({ "bases": { "url": bases.url, "secret": bases.secret }, "files": { "url": files.url, "secret": files.secret } }),
        Err(Stopped::Refused(message)) => json!({ "message": message }),
        Err(Stopped::Unsure(unsure)) => json!({ "unsure": unsure }),
    }
}

fn main() {
    // What ciphers what is said to Cloudflare: said once, for the whole program.
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    botzcore_plugin::serve(answer);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_token_and_an_account_are_told_by_how_they_look() {
        assert!(is_token(&"a1-_".repeat(10)));
        assert!(!is_token("short"));
        assert!(!is_token(&"a b ".repeat(10)));
        assert!(is_account(&"0f".repeat(16)));
        assert!(!is_account(&"0F".repeat(16)));
        assert!(!is_account("0f"));
    }

    #[test]
    fn the_secret_is_long_and_goes_in_an_address() {
        let (one, other) = (secret().ok().unwrap(), secret().ok().unwrap());
        assert_eq!(one.len(), 43);
        assert!(one.bytes().all(|letter| letter.is_ascii_alphanumeric() || letter == b'-' || letter == b'_'));
        assert_ne!(one, other);
    }

    #[test]
    fn what_is_asked_of_it_and_is_not_its_own_is_said_so_without_asking_anyone() {
        assert!(answer(json!({ "ask": "sing" }))["message"].is_string());
        assert!(answer(json!({ "ask": "connect", "token": "short" }))["message"].is_string());
        assert!(answer(json!({ "ask": "connect", "token": "a".repeat(40), "account": "not one" }))["message"].is_string());
    }

    #[test]
    fn why_cloudflare_said_no_is_read_in_its_own_words() {
        assert_eq!(refusal(&json!({ "success": false, "errors": [{ "message": "one." }, { "message": "two." }] })), "one. two.");
        assert_eq!(refusal(&json!({ "success": false })), "no reason given");
    }
}
