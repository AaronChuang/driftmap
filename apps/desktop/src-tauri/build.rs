fn main() {
    // Declaring the app's commands makes each one a permission, so a capability can grant the viewer pages only save_file.
    let commands = &[
        "choose_repository",
        "open_repository",
        "recent_repositories",
        "save_file",
        "current_language",
        "note_start_page",
        "viewer_api",
        "merge_base",
        "install_packages",
        "skipped_parts",
        "skip_part",
        "reset_repository",
        "diagnostics_record",
    ];
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(commands)))
        .expect("failed to build the app's permissions");
}
