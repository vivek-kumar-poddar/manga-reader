use std::io::{self, BufWriter, Write};

use crate::indexing::ScanIssue;

pub struct ImportReport(pub Vec<ScanIssue>);

impl tauri::Resource for ImportReport {}

impl ImportReport {
    pub fn write_to(&self, file: &mut std::fs::File) -> io::Result<()> {
        let mut writer = BufWriter::new(file);
        for (index, issue) in self.0.iter().enumerate() {
            if index > 0 {
                writer.write_all(b"\n")?;
            }
            write!(writer, "{}: {}", issue.path, issue.reason)?;
        }
        writer.flush()
    }
}
