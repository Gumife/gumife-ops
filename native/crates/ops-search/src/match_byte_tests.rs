#![cfg(test)]
//! `matchByte` 让调用方把 hex 窗口瞄准一行里看不见的命中。
//!
//! 三个断言分别钉住：截断行必须给出文件字节偏移；完整行不该付这份 payload；
//! 多字节字符下行内偏移按**字节**计（#1113 踩过按字符计的坑）。

use super::*;

struct Fixture {
    root: PathBuf,
}

impl Fixture {
    fn new(tag: &str) -> Self {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!("dsh-ops-match-byte-{tag}-{}-{stamp}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        Self { root }
    }
    fn file(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.root.join(name);
        std::fs::write(&path, bytes).unwrap();
        path
    }
    fn request(&self, tool: &str, args: serde_json::Value) -> Request {
        let mut args = args;
        args["path"] = json!(self.root.to_string_lossy());
        serde_json::from_value(json!({
            "root": self.root,
            "scope": "match-byte-test",
            "tool": tool,
            "args": args,
        }))
        .unwrap()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

/// 第二行在文件里的起始偏移："AB\n" 占 3 字节。
const LINE2_START: usize = 3;

#[test]
fn a_cut_line_reports_the_file_byte_offset_of_the_match() {
    let fixture = Fixture::new("cut");
    let mut body = String::from("AB\n");
    body.push_str(&"x".repeat(2_100));
    body.push_str("needle");
    body.push_str(&"y".repeat(200_000));
    body.push('\n');
    fixture.file("long.txt", body.as_bytes());

    let value = dispatch(&fixture.request("grep", json!({"pattern": "needle"}))).unwrap();
    let item = &value["items"][0];
    assert_eq!(item["line"], json!(2), "{value}");
    assert_eq!(item["truncatedInLine"], json!(true), "{value}");
    assert_eq!(
        item["matchByte"],
        json!(LINE2_START + 2_100),
        "行基址 + 行内字节偏移: {value}"
    );
}

#[test]
fn a_whole_line_pays_no_match_byte() {
    let fixture = Fixture::new("whole");
    fixture.file("small.txt", b"needle\n");

    let value = dispatch(&fixture.request("grep", json!({"pattern": "needle"}))).unwrap();
    let item = &value["items"][0];
    assert_eq!(item["line"], json!(1), "{value}");
    assert!(
        item.get("matchByte").is_none(),
        "完整行已经看得见命中，不该再付一份偏移: {value}"
    );
}

#[test]
fn a_multibyte_prefix_counts_bytes_not_characters() {
    let fixture = Fixture::new("multibyte");
    // 每个 "é" 是 2 字节：1_100 个字符 = 2_200 字节。按字符计会得到 1_100。
    let prefix = "é".repeat(1_100);
    let mut body = String::from(&prefix);
    body.push_str("needle");
    body.push_str(&"y".repeat(200_000));
    body.push('\n');
    fixture.file("wide.txt", body.as_bytes());

    let value = dispatch(&fixture.request("grep", json!({"pattern": "needle"}))).unwrap();
    let item = &value["items"][0];
    assert_eq!(item["truncatedInLine"], json!(true), "{value}");
    assert_eq!(
        item["matchByte"],
        json!(2_200),
        "hex 行要的是字节偏移，不是字符下标: {value}"
    );
}
