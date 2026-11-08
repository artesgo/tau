mod ingredients;
mod people;
mod recipes;

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            recipes::get_recipes,
            recipes::add_recipe,
            recipes::update_recipe,
            recipes::delete_recipe,
            recipes::export_recipes,
            recipes::import_recipes,
            ingredients::get_ingredients,
            ingredients::add_category,
            ingredients::add_ingredient,
            ingredients::move_ingredient,
            ingredients::rename_ingredient,
            ingredients::delete_ingredient,
            people::get_people,
            people::add_person,
            people::remove_person
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
