import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from "react";
type Recipe = { title: string; instructions: string; ingredients: string };

function Recipes() {
	let [recipes, setRecipes] = useState([] as Recipe[]);

	useEffect(() => {
		    let cancelled = false; // invoke has no AbortSignal, so guard manually

				invoke<Recipe[]>("get_recipes")
					.then((recipes: any[]) => setRecipes(recipes))
					.catch (err => {
						if (!cancelled) throw err;
					});
				return () => {
					cancelled = true;
				};
	}, []);

	return (
		<>
			<h1>Recipes</h1>
			<div className="row">
				{recipes.map((recipe: { title: string; instructions: string }) => (
					<button key={recipe.title}>{recipe.instructions}</button>
				))}
			</div>
		</>
	);
}

export default Recipes;
