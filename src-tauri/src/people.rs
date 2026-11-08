use std::{fs, path::PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Deserialize, Default)]
struct People {
    people: Vec<String>,
}

impl People {
    fn add(&mut self, name: String) -> Result<(), String> {
        let name = name.trim().to_string();
        if name.is_empty() {
            return Err("person name is required".into());
        }
        // names identify people in the frontend ratings, so they must be unique
        if self.people.iter().any(|person| person.eq_ignore_ascii_case(&name)) {
            return Err("person already exists".into());
        }
        self.people.push(name);
        Ok(())
    }

    fn remove(&mut self, name: &str) {
        self.people.retain(|person| person != name);
    }
}

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("people.json"))
}

fn load(app: &AppHandle) -> Result<People, String> {
    let path = path(app)?;
    if !path.exists() {
        return Ok(People::default());
    }
    let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&raw).map_err(|e| e.to_string())
}

fn save(app: &AppHandle, people: &People) -> Result<(), String> {
    let path = path(app)?;
    let tmp = path.with_extension("json.tmp");
    let raw = serde_json::to_string_pretty(people).map_err(|e| e.to_string())?;
    fs::write(&tmp, raw).map_err(|e| e.to_string())?;
    // write-then-rename so a crash mid-write can't truncate the real file
    fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_people(app: AppHandle) -> Result<Vec<String>, String> {
    Ok(load(&app)?.people)
}

#[tauri::command]
pub fn add_person(app: AppHandle, name: String) -> Result<(), String> {
    let mut people = load(&app)?;
    people.add(name)?;
    save(&app, &people)
}

#[tauri::command]
pub fn remove_person(app: AppHandle, name: String) -> Result<(), String> {
    let mut people = load(&app)?;
    people.remove(&name);
    save(&app, &people)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn people() -> People {
        let mut people = People::default();
        people.add("Ana".into()).unwrap();
        people.add("Ben".into()).unwrap();
        people
    }

    #[test]
    fn add_trims_and_appends() {
        let mut people = People::default();
        people.add("  Ana  ".into()).unwrap();
        assert_eq!(people.people, vec!["Ana"]);
    }

    #[test]
    fn add_rejects_duplicate_and_blank_names() {
        let mut people = people();
        assert!(people.add("ana".into()).is_err());
        assert!(people.add("   ".into()).is_err());
        assert_eq!(people.people.len(), 2);
    }

    #[test]
    fn remove_drops_only_that_person() {
        let mut people = people();
        people.remove("Ana");
        assert_eq!(people.people, vec!["Ben"]);
    }
}
