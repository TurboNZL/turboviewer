//! The home network: this computer's address, finding phones, one small web server and one small web client. Only addresses of a home network are talked to.
use serde_json::{json, Value};
use std::{collections::BTreeMap, io::{Read, Write}, net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket}, sync::{atomic::{AtomicBool, AtomicUsize, Ordering}, Arc, Mutex}, thread, time::{Duration, Instant}};

pub const PATH: &str = "/turboviewer-sync";
/// Where this computer listens; phones look here.
pub const PORT: u16 = 8767;
const PHONE: u16 = 8765;
const DISCOVERY: u16 = 8766;
const MOST: usize = 64 * 1024 * 1024;

pub fn home(ip: Ipv4Addr) -> bool { ip.is_private() }
/// This computer's address on the home network (no packet is sent: it only picks the way out).
pub fn local_ip() -> Option<Ipv4Addr> {
    let s = UdpSocket::bind("0.0.0.0:0").ok()?; s.connect("10.255.255.255:1").ok()?;
    match s.local_addr().ok()?.ip() { IpAddr::V4(i) if home(i) => Some(i), _ => None }
}
pub fn tidy(name: &str, or: &str) -> String { let s: String = name.chars().filter(|c| c.is_alphanumeric() || " _.()-".contains(*c)).collect::<String>().trim().chars().take(40).collect(); if s.is_empty() { or.into() } else { s } }

/// Every phone running TurboViewer that answers: address -> name. `all`: also those whose pairing screen is closed.
pub fn discover(all: bool) -> BTreeMap<String, String> {
    let me = local_ip(); let mut to = vec![Ipv4Addr::BROADCAST]; if let Some(i) = me { let o = i.octets(); to.push(Ipv4Addr::new(o[0], o[1], o[2], 255)); }
    let mut found = probe(&to, DISCOVERY, Duration::from_millis(1500), all, &home); if let (true, Some(i)) = (found.is_empty(), me) { found = sweep(i, all); } found
}
pub fn probe(to: &[Ipv4Addr], port: u16, wait: Duration, all: bool, ok: &dyn Fn(Ipv4Addr) -> bool) -> BTreeMap<String, String> {
    let mut found = BTreeMap::new(); let Ok(s) = UdpSocket::bind("0.0.0.0:0") else { return found }; let _ = s.set_broadcast(true);
    for t in to { let _ = s.send_to(b"TVSYNC?", (*t, port)); }
    let end = Instant::now() + wait; let mut b = [0u8; 512];
    while let Some(left) = end.checked_duration_since(Instant::now()).filter(|d| !d.is_zero()) {
        let _ = s.set_read_timeout(Some(left)); let (n, from) = match s.recv_from(&mut b) { Ok(x) => x, Err(e) if e.kind() == std::io::ErrorKind::ConnectionReset => continue, Err(_) => break };
        let IpAddr::V4(ip) = from.ip() else { continue }; let v: Value = serde_json::from_slice(&b[..n]).unwrap_or_default();
        if let Some(p) = v["port"].as_u64().filter(|p| (1024..=65535).contains(p)) { if v["tv"] == 1 && (all || v["open"] != false) && ok(ip) { found.insert(format!("{ip}:{p}"), tidy(v["name"].as_str().unwrap_or(""), "Phone")); } }
    }
    found
}
/// Some routers do not pass broadcasts between their networks, but a phone still answers a plain request: asks every address of this /24, at once.
fn sweep(me: Ipv4Addr, all: bool) -> BTreeMap<String, String> {
    let found = Arc::new(Mutex::new(BTreeMap::new())); let o = me.octets();
    let l: Vec<_> = (1..255u8).filter(|i| *i != o[3]).map(|i| { let f = found.clone(); let at = format!("{}.{}.{}.{i}:{PHONE}", o[0], o[1], o[2]); thread::spawn(move || {
        let Some((200, b)) = request(&at, "GET", &format!("{PATH}/hello"), None, Duration::from_millis(400), Duration::from_secs(1)) else { return }; let v: Value = serde_json::from_str(&b).unwrap_or_default();
        if v["tv"] == 1 && (all || v["open"] != false) { f.lock().unwrap_or_else(|e| e.into_inner()).insert(at, tidy(v["name"].as_str().unwrap_or(""), "Phone")); }
    }) }).collect();
    for t in l { let _ = t.join(); } let m = found.lock().unwrap_or_else(|e| e.into_inner()).clone(); m
}

/// One request; None when nobody answered. `at` is "192.168.1.20:8765", with or without http://.
pub fn request(at: &str, method: &str, path: &str, body: Option<&str>, connect: Duration, read: Duration) -> Option<(u16, String)> {
    let at: SocketAddr = at.trim_start_matches("http://").trim_end_matches('/').parse().ok()?; let IpAddr::V4(ip) = at.ip() else { return None }; if !home(ip) && !ip.is_loopback() { return None; }
    let mut s = TcpStream::connect_timeout(&at, connect).ok()?; s.set_read_timeout(Some(read)).ok()?; s.set_write_timeout(Some(read)).ok()?;
    let b = body.unwrap_or(""); s.write_all(format!("{method} {path} HTTP/1.1\r\nHost: {at}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", b.len()).as_bytes()).ok()?; s.write_all(b.as_bytes()).ok()?;
    let (head, body) = message(&mut s, true)?; Some((head.split(' ').nth(1)?.parse().ok()?, String::from_utf8(body).ok()?))
}
/// Head and body of one HTTP message. Without a length, a body lasts until the other side closes (`to_end`), or there is none.
fn message(s: &mut TcpStream, to_end: bool) -> Option<(String, Vec<u8>)> {
    let (mut all, mut b) = (vec![], [0u8; 16384]);
    let split = loop { let n = s.read(&mut b).ok()?; if n == 0 { return None; } all.extend_from_slice(&b[..n]); if let Some(i) = all.windows(4).position(|w| w == b"\r\n\r\n") { break i; } if all.len() > 32_768 { return None; } };
    let head = String::from_utf8_lossy(&all[..split]).into_owned(); let mut body = all.split_off(split + 4);
    let len = match header(&head, "content-length") { Some(l) => Some(l.parse::<usize>().ok()?), None if to_end => None, None => Some(0) }; if len.is_some_and(|l| l > MOST) { return None; }
    while len.is_none_or(|l| body.len() < l) { let n = s.read(&mut b).ok()?; if n == 0 { if len.is_some() { return None; } break; } body.extend_from_slice(&b[..n]); if body.len() > MOST { return None; } }
    if let Some(l) = len { body.truncate(l); } Some((head, body))
}
fn header<'a>(head: &'a str, name: &str) -> Option<&'a str> { head.lines().skip(1).filter_map(|l| l.split_once(':')).find(|(k, _)| k.trim().eq_ignore_ascii_case(name)).map(|(_, v)| v.trim()) }

/// (who asks, method, path with its query, body) -> (status, answer)
pub type Answer = dyn Fn(Ipv4Addr, &str, &str, &str) -> (u16, String) + Send + Sync;
/// A server that lasts until it is dropped. Only the home network and this computer are answered, and never a web page (a browser sends `Origin`).
pub struct Server { pub port: u16, stop: Arc<AtomicBool> }
impl Server {
    pub fn open(port: u16, answer: Arc<Answer>) -> std::io::Result<Server> {
        let l = TcpListener::bind(("0.0.0.0", port))?; let port = l.local_addr()?.port(); let stop = Arc::new(AtomicBool::new(false)); let (end, busy) = (stop.clone(), Arc::new(AtomicUsize::new(0)));
        thread::spawn(move || for s in l.incoming() {
            if end.load(Ordering::SeqCst) { break; } let Ok(mut s) = s else { thread::sleep(Duration::from_millis(50)); continue };
            if busy.fetch_add(1, Ordering::SeqCst) >= 16 { busy.fetch_sub(1, Ordering::SeqCst); continue; }
            let (answer, busy) = (answer.clone(), busy.clone());
            thread::spawn(move || { let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| one(&mut s, &*answer))); busy.fetch_sub(1, Ordering::SeqCst); });
        });
        Ok(Server { port, stop })
    }
}
impl Drop for Server { fn drop(&mut self) { self.stop.store(true, Ordering::SeqCst); let _ = TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], self.port)), Duration::from_millis(300)); } }
fn one(s: &mut TcpStream, answer: &Answer) -> Option<()> {
    let IpAddr::V4(ip) = s.peer_addr().ok()?.ip() else { return None }; let _ = s.set_read_timeout(Some(Duration::from_secs(20))); let _ = s.set_write_timeout(Some(Duration::from_secs(20)));
    let (code, text) = if !home(ip) && !ip.is_loopback() { (403, "no".into()) } else {
        let (head, body) = message(s, false)?; let mut l = head.lines().next()?.split(' '); let (method, path) = (l.next()?, l.next()?);
        if header(&head, "origin").is_some() { (403, "no".into()) } else { answer(ip, method, path, std::str::from_utf8(&body).ok()?) }
    };
    s.write_all(format!("HTTP/1.1 {code} {}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", if code == 200 { "OK" } else { "No" }, text.len()).as_bytes()).ok()?;
    s.write_all(text.as_bytes()).ok()?; s.flush().ok()
}

/// While a pairing screen is up: holds the sealed history for a phone that has the code, takes the phone's, and passes on "may I pair?".
pub struct Pairing { pub server: Server, ask: Arc<Mutex<Asked>> }
#[derive(Default)] struct Asked { who: Option<Ipv4Addr>, answer: String, code: String }
impl Pairing {
    /// `ports` are tried in turn; 0 is any.
    pub fn open(ports: &[u16], sealed: String, name: String, tell: Arc<dyn Fn(Value) + Send + Sync>) -> std::io::Result<Pairing> {
        let ask = Arc::new(Mutex::new(Asked::default())); let a = ask.clone(); let (root, hello, asks) = (PATH.to_string(), format!("{PATH}/hello"), format!("{PATH}/ask"));
        let until = Instant::now() + Duration::from_secs(600);
        let answer: Arc<Answer> = Arc::new(move |ip, method, path, body| {
            if Instant::now() > until { return (404, "not found".into()); } // the code was shown long enough
            let mut st = a.lock().unwrap_or_else(|e| e.into_inner()); let p = path.split('?').next().unwrap_or("");
            match (method, p) {
                ("GET", p) if p == hello => (200, json!({ "tv": 1, "name": name, "open": true }).to_string()),
                ("GET", p) if p == asks => (200, if st.who != Some(ip) { json!({ "state": "none" }) } else if st.answer.is_empty() { json!({ "state": "waiting" }) } else if st.answer == "yes" { json!({ "state": "yes", "code": st.code }) } else { json!({ "state": "no" }) }.to_string()),
                ("POST", p) if p == asks && body.len() <= 2000 => { let who = tidy(serde_json::from_str::<Value>(body).unwrap_or_default()["device"].as_str().unwrap_or(""), "A phone"); *st = Asked { who: Some(ip), ..Default::default() }; drop(st); tell(json!({ "type": "asking", "name": who })); (200, json!({ "state": "waiting" }).to_string()) }
                ("GET", p) if p == root => (200, sealed.clone()),
                ("POST", p) if p == root && !body.is_empty() => { drop(st); tell(json!({ "type": "received", "json": body })); (200, json!({ "ok": true }).to_string()) }
                _ => (404, "not found".into()),
            }
        });
        let mut last = None; for p in ports { match Server::open(*p, answer.clone()) { Ok(server) => return Ok(Pairing { server, ask }), Err(e) => last = Some(e) } } Err(last.unwrap_or_else(|| std::io::ErrorKind::AddrInUse.into()))
    }
    pub fn reply(&self, yes: bool, code: &str) { let mut a = self.ask.lock().unwrap_or_else(|e| e.into_inner()); a.answer = if yes { "yes" } else { "no" }.into(); a.code = if yes { code.into() } else { String::new() }; }
}
