//! One directory read that returns everything the scan needs, identities included.
//!
//! `FindFirstFile` reports names, attributes, sizes and times, but not which object an
//! entry is. The scan still asked the handle for `(dev, ino)` afterwards, which costs a
//! path query per entry (148 us here). `GetFileInformationByHandleEx` with
//! `FileIdBothDirectoryInfo` returns the whole directory in one call, and every entry
//! carries its 64-bit file id next to the name, so the identity arrives with the
//! enumeration instead of a second round trip per entry.
use std::{ffi::OsString, io, mem::offset_of, os::windows::ffi::OsStringExt, os::windows::io::RawHandle};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT, FILE_ID_BOTH_DIR_INFO,
    FileIdBothDirectoryInfo, GetFileInformationByHandleEx, GetVolumeInformationByHandleW,
};

const BUFFER_BYTES: usize = 64 * 1024;
const ERROR_NO_MORE_FILES: i32 = 18;

/// One enumerated directory entry, with the identity the enumeration reported.
#[derive(Clone, Debug)]
pub struct DirEntryInfo {
    /// The entry name, without a path.
    pub name: OsString,
    /// FILE_ATTRIBUTE_DIRECTORY.
    pub directory: bool,
    /// FILE_ATTRIBUTE_REPARSE_POINT: a link, a junction or a mount point.
    pub reparse: bool,
    /// File size in bytes (0 for directories).
    pub len: u64,
    /// Last write time in 100 ns ticks since 1601.
    pub mtime_ticks: u64,
    /// The 64-bit file id this entry names, comparable with a handle's file index.
    pub file_id: u64,
}

/// The volume serial number of the volume `handle` was opened on.
pub fn volume_serial(handle: RawHandle) -> io::Result<u32> {
    let mut serial = 0u32;
    let ok = unsafe {
        GetVolumeInformationByHandleW(
            handle,
            std::ptr::null_mut(),
            0,
            &mut serial,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            0,
        )
    };
    if ok == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(serial)
}

/// Every entry of the directory `handle` names, in the order the system returns them.
pub fn list_from_handle(handle: RawHandle) -> io::Result<Vec<DirEntryInfo>> {
    let mut entries = Vec::new();
    let mut buffer = vec![0u8; BUFFER_BYTES];
    loop {
        let ok = unsafe {
            GetFileInformationByHandleEx(
                handle,
                FileIdBothDirectoryInfo,
                buffer.as_mut_ptr().cast(),
                buffer.len() as u32,
            )
        };
        if ok == 0 {
            let error = io::Error::last_os_error();
            if error.raw_os_error() == Some(ERROR_NO_MORE_FILES) {
                return Ok(entries);
            }
            return Err(error);
        }
        let mut offset = 0usize;
        loop {
            // Safety: the system filled `buffer` with a chain of FILE_ID_BOTH_DIR_INFO records,
            // each `NextEntryOffset` bytes after the previous one, ending at an offset of 0.
            let entry: &FILE_ID_BOTH_DIR_INFO = unsafe { &*(buffer.as_ptr().add(offset).cast()) };
            let name_start = offset + offset_of!(FILE_ID_BOTH_DIR_INFO, FileName);
            let units = entry.FileNameLength as usize / 2;
            let name = OsString::from_wide(unsafe {
                std::slice::from_raw_parts(buffer.as_ptr().add(name_start).cast::<u16>(), units)
            });
            if name != "." && name != ".." {
                entries.push(DirEntryInfo {
                    name,
                    directory: entry.FileAttributes & FILE_ATTRIBUTE_DIRECTORY != 0,
                    reparse: entry.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0,
                    len: entry.EndOfFile.max(0) as u64,
                    mtime_ticks: entry.LastWriteTime as u64,
                    file_id: entry.FileId as u64,
                });
            }
            if entry.NextEntryOffset == 0 {
                break;
            }
            offset += entry.NextEntryOffset as usize;
        }
        // A full buffer means the directory continues: the next call resumes where this one
        // stopped, because the handle keeps its position.
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::windows::io::AsRawHandle;

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("dsh-ops-info-{tag}-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::write(dir.join("a.txt"), b"hello").unwrap();
        dir
    }

    #[test]
    fn lists_entries_with_size_and_id() {
        let dir = temp_dir("list");
        // A directory handle needs FILE_LIST_DIRECTORY plus backup semantics; File::open
        // asks for GENERIC_READ, which a directory does not grant.
        let directory = {
            use std::os::windows::fs::OpenOptionsExt;
            const FILE_LIST_DIRECTORY: u32 = 0x0001;
            const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
            std::fs::OpenOptions::new()
                .access_mode(FILE_LIST_DIRECTORY)
                .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
                .open(&dir)
                .unwrap()
        };
        let entries = list_from_handle(directory.as_raw_handle()).unwrap();
        let names: Vec<String> = entries.iter().map(|entry| entry.name.to_string_lossy().to_string()).collect();
        assert!(names.contains(&"a.txt".to_string()));
        assert!(names.contains(&"sub".to_string()));
        assert_eq!(entries.len(), 2);
        let file = entries.iter().find(|entry| entry.name == "a.txt").unwrap();
        assert!(!file.directory);
        assert_eq!(file.len, 5);
        let sub = entries.iter().find(|entry| entry.name == "sub").unwrap();
        assert!(sub.directory);
        assert!(file.file_id != 0);
        let serial = volume_serial(directory.as_raw_handle()).unwrap();
        assert!(serial != 0);
        assert!(entries.iter().all(|entry| entry.file_id != 0));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
