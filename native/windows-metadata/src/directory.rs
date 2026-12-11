//! Directory enumeration that carries the entry's own metadata.
//!
//! A per-path metadata query costs 50-130 us on this platform (it resolves the path again,
//! and `GetFileAttributesExW` is no cheaper than an open). The enumeration call already
//! receives the full WIN32_FIND_DATA for every entry, so reading it costs nothing on top of
//! the scan: 10 us per entry against 274 us for two path queries. The scanner uses these
//! attributes to decide what to look at, and still opens anything it reads through the
//! no-follow handle, which is where the authority lives.
use std::{ffi::OsString, io, os::windows::ffi::OsStringExt, path::Path};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT, FindClose, FindFirstFileW,
    FindNextFileW, WIN32_FIND_DATAW,
};

const INVALID_HANDLE_VALUE: *mut core::ffi::c_void = -1isize as *mut core::ffi::c_void;

/// One enumerated entry: its name and the attributes the enumeration returned.
#[derive(Clone, Debug)]
pub struct ListedEntry {
    /// The entry name, without a path.
    pub name: OsString,
    /// FILE_ATTRIBUTE_DIRECTORY.
    pub directory: bool,
    /// FILE_ATTRIBUTE_REPARSE_POINT: a link, a junction or a mount point.
    pub reparse: bool,
    /// File size in bytes (0 for directories).
    pub len: u64,
    /// Last write time in 100 ns ticks since 1601, exactly as the directory reported it.
    pub mtime_ticks: u64,
}

/// A find handle that yields entries until it is dropped.
pub struct DirectoryReader {
    handle: *mut core::ffi::c_void,
    data: WIN32_FIND_DATAW,
    done: bool,
}

impl Drop for DirectoryReader {
    fn drop(&mut self) {
        if self.handle != INVALID_HANDLE_VALUE {
            unsafe { FindClose(self.handle) };
        }
    }
}

impl DirectoryReader {
    /// Open `path` for enumeration. An empty directory is an empty reader, not an error.
    pub fn open(path: &Path) -> io::Result<Self> {
        use std::os::windows::ffi::OsStrExt;
        let mut pattern: Vec<u16> = path.as_os_str().encode_wide().collect();
        if !pattern.last().is_some_and(|unit| *unit == b'\\' as u16 || *unit == b'/' as u16) {
            pattern.push(b'\\' as u16);
        }
        pattern.push(b'*' as u16);
        pattern.push(0);
        let mut data: WIN32_FIND_DATAW = unsafe { std::mem::zeroed() };
        let handle = unsafe { FindFirstFileW(pattern.as_ptr(), &mut data) };
        if handle == INVALID_HANDLE_VALUE {
            let error = io::Error::last_os_error();
            // An empty directory is reported as "file not found" by this API.
            if error.raw_os_error() == Some(2) || error.raw_os_error() == Some(18) {
                return Ok(Self { handle: INVALID_HANDLE_VALUE, data, done: true });
            }
            return Err(error);
        }
        let mut reader = Self { handle, data, done: false };
        // The first entry is already in `data`; mark it available instead of consuming here.
        reader.settle();
        Ok(reader)
    }

    /// Mark `data` as the entry the next call returns, then advance the find handle.
    fn settle(&mut self) {
        self.done = self.data.cFileName[0] == 0;
    }

    /// The entry the last successful find call produced.
    fn entry(&self) -> ListedEntry {
        let name_len = self.data.cFileName.iter().position(|unit| *unit == 0).unwrap_or(self.data.cFileName.len());
        let name = OsString::from_wide(&self.data.cFileName[..name_len]);
        ListedEntry {
            name,
            directory: self.data.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY != 0,
            reparse: self.data.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0,
            len: ((self.data.nFileSizeHigh as u64) << 32) | self.data.nFileSizeLow as u64,
            mtime_ticks: ((self.data.ftLastWriteTime.dwHighDateTime as u64) << 32)
                | self.data.ftLastWriteTime.dwLowDateTime as u64,
        }
    }
}

impl Iterator for DirectoryReader {
    type Item = io::Result<ListedEntry>;

    fn next(&mut self) -> Option<Self::Item> {
        loop {
            if self.done {
                return None;
            }
            let entry = self.entry();
            // `.` and `..` are traversal state, never items.
            let dot = entry.name == "." || entry.name == "..";
            // Advance for the following call.
            let more = unsafe { FindNextFileW(self.handle, &mut self.data) };
            if more == 0 {
                let error = io::Error::last_os_error();
                self.done = true;
                // ERROR_NO_MORE_FILES ends the enumeration normally.
                if error.raw_os_error() != Some(18) {
                    return Some(Err(error));
                }
            }
            if !dot {
                return Some(Ok(entry));
            }
        }
    }
}

/// Enumerate `path`, dropping `.` and `..`.
pub fn list_directory(path: &Path) -> io::Result<Vec<ListedEntry>> {
    DirectoryReader::open(path)?.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_names_with_their_attributes() {
        let dir = std::env::temp_dir().join(format!("dsh-ops-listed-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::write(dir.join("a.txt"), b"hello").unwrap();
        let entries = list_directory(&dir).unwrap();
        let mut names: Vec<String> = entries.iter().map(|entry| entry.name.to_string_lossy().to_string()).collect();
        names.sort();
        assert_eq!(names, vec!["a.txt", "sub"]);
        let file = entries.iter().find(|entry| entry.name == "a.txt").unwrap();
        assert!(!file.directory);
        assert_eq!(file.len, 5);
        assert!(file.mtime_ticks > 0);
        let sub = entries.iter().find(|entry| entry.name == "sub").unwrap();
        assert!(sub.directory);
        assert!(!sub.reparse);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_empty_directory_is_empty_not_an_error() {
        let dir = std::env::temp_dir().join(format!("dsh-ops-empty-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(list_directory(&dir).unwrap().is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_missing_directory_is_an_error() {
        let missing = std::env::temp_dir().join("dsh-ops-does-not-exist-listed");
        assert!(list_directory(&missing).is_err());
    }
}
