use std::path::Path;

fn main() {
    println!("cargo:rerun-if-changed=gen/frontend-dist");
    println!("cargo:rerun-if-changed=gen/help/changelog.txt");
    println!("cargo:rerun-if-changed=gen/help/help-data-rust.json.gz");

    let index = Path::new("gen/frontend-dist/index.html");
    let changelog = Path::new("gen/help/changelog.txt");
    let help = Path::new("gen/help/help-data-rust.json.gz");
    if !index.exists() || !changelog.exists() || !help.exists() {
        panic!("Missing generated Tauri assets under src-tauri/gen/. Run `npm run build` from the repository root first.");
    }
    tauri_build::build()
}
