//! The enumeration reports its own 64-bit file id; the scanner's stamps and cursors use
//! cap-std's `(dev, ino)`. This test pins the two mappings together before any caller
//! relies on the enumeration's identity: if they ever disagree, a stamp would change
//! meaning, which is a semantic change and not a speed-up.
#![cfg(windows)]

use cap_fs_ext::MetadataExt;
use cap_std::ambient_authority;
use std::os::windows::io::AsRawHandle;

#[test]
fn the_enumerated_file_id_matches_the_handle_identity() {
    let root = std::env::temp_dir().join(format!("dsh-ops-idmap-{}", std::process::id()));
    std::fs::create_dir_all(root.join("sub")).unwrap();
    std::fs::write(root.join("a.txt"), b"hello").unwrap();
    std::fs::write(root.join("b.txt"), b"world!").unwrap();

    let directory = cap_std::fs::Dir::open_ambient_dir(&root, ambient_authority()).unwrap();
    let entries = dsh_ops_windows_metadata::directory_info::list_from_handle(directory.as_raw_handle())
        .unwrap();
    let serial = dsh_ops_windows_metadata::directory_info::volume_serial(directory.as_raw_handle())
        .unwrap();
    assert_eq!(entries.len(), 3);

    for entry in &entries {
        let name = entry.name.to_string_lossy().to_string();
        let metadata = directory.symlink_metadata(&name).unwrap();
        assert_eq!(
            entry.file_id,
            metadata.ino(),
            "file id for {name} must equal the handle identity"
        );
        assert_eq!(
            u64::from(serial),
            metadata.dev(),
            "volume serial for {name} must equal the handle dev"
        );
        assert_eq!(entry.len, metadata.len(), "size for {name}");
    }

    // The handle keeps the directory open; release it before removing the tree.
    drop(directory);
    std::fs::remove_dir_all(&root).unwrap();
}
