mod ingredients;
mod people;
mod recipes;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            recipes::get_recipes,
            recipes::add_recipe,
            recipes::update_recipe,
            recipes::delete_recipe,
            recipes::export_recipes,
            recipes::export_recipes_json,
            recipes::import_recipes,
            recipes::import_recipes_json,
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
