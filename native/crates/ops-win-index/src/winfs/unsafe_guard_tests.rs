//! Executable constraint: this crate's unsafe lives in exactly two modules.
//!
//! The crate root denies `unsafe_code`, so a third island cannot compile by
//! accident. This test covers the half the compiler cannot state: that `sys`
//! and `links` really are the two files carrying it. The sweep reads the
//! directory instead of a hardcoded list, so a file added later cannot join
//! them without turning this test red - a list would only ever check the files
//! somebody remembered to list.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

/// The documented islands, in the order the module map names them.
const ALLOWED: [&str; 2] = ["links.rs", "sys.rs"];

#[test]
fn unsafe_is_confined_to_the_two_documented_modules() {
    // The needles are assembled from fragments: written literally, this file
    // would match its own source (it has to name the construct it searches for).
    let word = ["uns", "afe"].concat();
    let needles = [
        format!("{word} {{"),
        format!("{word} fn"),
        format!("{word} extern"),
    ];
    let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/winfs");
    let mut by_file: BTreeMap<String, usize> = BTreeMap::new();
    for entry in fs::read_dir(&directory).expect("src/winfs is readable") {
        let path = entry.expect("directory entry").path();
        if path.extension().and_then(|value| value.to_str()) != Some("rs") {
            continue;
        }
        let name = path
            .file_name()
            .and_then(|value| value.to_str())
            .expect("a UTF-8 file name")
            .to_owned();
        let source = fs::read_to_string(&path).expect("the source is readable");
        let found = source
            .lines()
            .filter(|line| {
                let text = line.trim_start();
                if text.starts_with("//") || text.starts_with("/*") || text.starts_with('*') {
                    return false;
                }
                needles.iter().any(|needle| text.contains(needle.as_str()))
            })
            .count();
        by_file.insert(name, found);
    }
    let mut carrying: Vec<String> = by_file
        .iter()
        .filter(|(_, count)| **count > 0)
        .map(|(name, _)| name.clone())
        .collect();
    carrying.sort();
    let mut expected: Vec<String> = ALLOWED.iter().map(|name| (*name).to_owned()).collect();
    expected.sort();
    assert_eq!(
        carrying, expected,
        "only {ALLOWED:?} may carry raw calls; found {by_file:?}"
    );
    for name in ALLOWED {
        assert!(
            by_file.get(name).copied().unwrap_or(0) > 0,
            "{name} is a documented island and must contain the raw calls"
        );
    }
}