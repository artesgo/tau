import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState, type FormEvent } from "react";
import { DeleteIcon } from "../icons/DeleteIcon";
import "./ratings.css";

type Recipe = { id: number; title: string; image: string };
type Ratings = Record<string, Record<string, number>>;

// shortcut: ratings live in this webview's localStorage and are keyed by
// person name, so they are per origin and lost when webview data is cleared;
// move to the backend if multiple devices must share them.
const RATINGS_KEY = "recipe-ratings";

function loadRatings(): Ratings {
	try {
		const saved = JSON.parse(localStorage.getItem(RATINGS_KEY) ?? "{}");
		return saved && typeof saved === "object" ? saved : {};
	} catch {
		return {};
	}
}

function RatingsView() {
	const [recipes, setRecipes] = useState<Recipe[]>([]);
	const [people, setPeople] = useState<string[]>([]);
	const [recipeId, setRecipeId] = useState("");
	const [query, setQuery] = useState("");
	const [ratings, setRatings] = useState<Ratings>(loadRatings);
	const [name, setName] = useState("");
	const [error, setError] = useState("");

	const refresh = async () => {
		try {
			const [recipeList, personList] = await Promise.all([
				invoke<Recipe[]>("get_recipes"),
				invoke<string[]>("get_people"),
			]);
			setRecipes(recipeList);
			setPeople(personList);
			setRecipeId((id) => id || String(recipeList[0]?.id ?? ""));
			setError("");
		} catch (e) {
			setError(String(e));
		}
	};

	useEffect(() => {
		refresh();
	}, []);

	useEffect(() => {
		localStorage.setItem(RATINGS_KEY, JSON.stringify(ratings));
	}, [ratings]);

	const addPerson = async (e: FormEvent) => {
		e.preventDefault();
		if (!name.trim()) return;
		try {
			await invoke("add_person", { name });
			setName("");
			await refresh();
		} catch (e) {
			setError(String(e));
		}
	};

	const removePerson = async (person: string) => {
		try {
			await invoke("remove_person", { name: person });
			// deleting a person takes their ratings with them
			setRatings((all) => {
				const next = { ...all };
				for (const id of Object.keys(next)) {
					const scores = { ...next[id] };
					delete scores[person];
					next[id] = scores;
				}
				return next;
			});
			await refresh();
		} catch (e) {
			setError(String(e));
		}
	};

	const rate = (person: string, score: number) => {
		if (!recipeId) return;
		setRatings((all) => {
			const scores = { ...all[recipeId] };
			// clicking the current score clears it
			if (scores[person] === score) delete scores[person];
			else scores[person] = score;
			return { ...all, [recipeId]: scores };
		});
	};

	const scores = ratings[recipeId] ?? {};
	const selected = recipes.find((recipe) => String(recipe.id) === recipeId);
	const needle = query.trim().toLowerCase();
	const matching = recipes.filter((recipe) =>
		(recipe.title || "Untitled").toLowerCase().includes(needle),
	);

	return (
		<div className="ratings">
			<h1>Ratings</h1>
			{error && <p className="error">{error}</p>}
			<form className="ratings-add" onSubmit={addPerson}>
				<input
					placeholder="Add person"
					aria-label="New person"
					value={name}
					onChange={(e) => setName(e.target.value)}
				/>
				<button type="submit">Add person</button>
			</form>
			{people.length > 0 && (
				<ul className="people">
					{people.map((person) => (
						<li key={person}>
							<span>{person}</span>
							<button
								className="icon-button danger"
								aria-label={`Remove ${person}`}
								title="Remove"
								onClick={() => removePerson(person)}
							>
								<DeleteIcon />
							</button>
						</li>
					))}
				</ul>
			)}
			{recipes.length === 0 ? (
				<p>No recipes to rate yet.</p>
			) : (
				<div className="ratings-layout">
					<div>
						<input
							className="ratings-search"
							type="search"
							placeholder="Search recipes"
							aria-label="Search recipes"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
						/>
						<ul className="ratings-recipes">
							{matching.map((recipe) => (
								<li key={recipe.id}>
									<button
										className={String(recipe.id) === recipeId ? "active" : ""}
										aria-pressed={String(recipe.id) === recipeId}
										onClick={() => setRecipeId(String(recipe.id))}
									>
										{recipe.title || "Untitled"}
									</button>
								</li>
							))}
							{!matching.length && <li className="empty">No recipes match.</li>}
						</ul>
					</div>
					<div>
						{selected?.image && (
							<img
								className="ratings-image"
								src={selected.image}
								alt={selected.title || "Recipe"}
							/>
						)}
						{people.length === 0 ? (
							<p>Add people to start rating.</p>
						) : (
							<ul className="rating-list">
								{people.map((person) => (
									<li key={person}>
										<span className="rating-name">{person}</span>
										<span
											className="rating-stars"
											role="group"
											aria-label={`Rating from ${person}`}
										>
											{[1, 2, 3, 4, 5].map((score) => (
												<button
													key={score}
													type="button"
													className={score <= (scores[person] ?? 0) ? "star on" : "star"}
													aria-label={`${score} star${score === 1 ? "" : "s"}`}
													onClick={() => rate(person, score)}
												>
													★
												</button>
											))}
										</span>
									</li>
								))}
							</ul>
						)}
					</div>
				</div>
			)}
		</div>
	);
}

export default RatingsView;
