// recipe lists (ingredients, instructions) are edited as plain inputs; this
// module is the bridge between those inputs and the task-list markdown the
// rest of the app reads (stock matching, the view modal's rendered list)

export type SectionBlock = { kind: "section"; text: string; level: number };
export type ItemBlock = { kind: "item"; text: string; done: boolean };
export type Block = SectionBlock | ItemBlock;

// same shape stock.ts matches; the empty-bracket form keeps "- []" placeholders
const TASK = /^\s*[-*]\s*\[([ xX]?)\]\s*/;
const HEADING = /^\s*(#{1,6})\s+/;
const ORDERED = /^\s*\d+[.)]\s+/;
const BULLET = /^\s*[-*+]\s+/;

export function parseList(markdown: string): Block[] {
	return markdown
		.split(/\r?\n/)
		.map((raw): Block | null => {
			const task = raw.match(TASK);
			if (task) {
				return { kind: "item", text: raw.slice(task[0].length), done: task[1] === "x" || task[1] === "X" };
			}
			const heading = raw.match(HEADING);
			if (heading) {
				const text = raw
					.slice(heading[0].length)
					.replace(/\s+#+\s*$/, "")
					.trim();
				return { kind: "section", text, level: heading[1].length };
			}
			// anything else (bullets, numbered steps, stray text) becomes a step
			const text = raw.replace(ORDERED, "").replace(BULLET, "").trim();
			return text ? { kind: "item", text, done: false } : null;
		})
		.filter((block): block is Block => block !== null);
}

export function serializeList(blocks: Block[]) {
	const lines: string[] = [];
	for (const block of blocks) {
		if (block.kind === "section") {
			// a blank line keeps sections out of the list above them
			if (lines.length) lines.push("");
			lines.push(`${"#".repeat(block.level)} ${block.text}`);
		} else {
			lines.push(`- [${block.done ? "x" : " "}] ${block.text}`);
		}
	}
	return lines.join("\n");
}

// drops rows the user left blank before the recipe is saved
export function compactList(markdown: string) {
	return serializeList(parseList(markdown).filter((block) => block.text.trim()));
}

// a multiline paste lands as one block per parsed line; a blank target row is
// filled by the first of them, otherwise the rows follow the target
export function insertPasted(blocks: Block[], index: number, text: string) {
	const pasted = parseList(text);
	if (!pasted.length) return blocks;
	const next = [...blocks];
	const blank = !blocks[index]?.text.trim();
	next.splice(blank ? index : index + 1, blank ? 1 : 0, ...pasted);
	return next;
}
