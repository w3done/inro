import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { CheerioAPI } from "cheerio";

interface TextNode {
    type: "text";
    data: string;
}

interface TagNode {
    type: "tag";
    name: string;
    attribs: Record<string, string>;
    children: DomNode[];
}

interface RootNode {
    type: "root";
    children: DomNode[];
}

type DomNode = TextNode | TagNode | RootNode | { type: string };

const SKIP_TAGS = new Set([
    "head",
    "script",
    "style",
    "noscript",
    "svg",
    "canvas",
    "button",
    "picture",
    "template",
    "select",
    "textarea",
    "iframe",
    "object",
    "audio",
    "video",
]);

const BLOCK_TAGS = new Set([
    "address",
    "article",
    "aside",
    "blockquote",
    "dd",
    "details",
    "dialog",
    "div",
    "dl",
    "dt",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hgroup",
    "hr",
    "li",
    "main",
    "nav",
    "ol",
    "p",
    "pre",
    "section",
    "small",
    "summary",
    "table",
    "tr",
    "ul",
]);

function isText(node: DomNode): node is TextNode {
    return node.type === "text" && "data" in node;
}

function isTag(node: DomNode): node is TagNode {
    return node.type === "tag" && "name" in node;
}

function hasChildren(node: DomNode): node is TagNode | RootNode {
    return "children" in node && Array.isArray(node.children);
}

function tagName(node: TagNode): string {
    return node.name.toLowerCase();
}

function isSkipped(node: TagNode): boolean {
    const { hidden, "aria-hidden": ariaHidden } = node.attribs;
    return (
        SKIP_TAGS.has(tagName(node)) ||
        ariaHidden === "true" ||
        (hidden !== undefined && hidden.toLowerCase() !== "until-found")
    );
}

/** Wrap inline content, keeping its outer whitespace outside the markers. */
function wrap(text: string, marker: string): string {
    const inner = text.trim();
    if (!inner) return text;
    return `${text.startsWith(" ") ? " " : ""}${marker}${inner}${marker}${text.endsWith(" ") ? " " : ""}`;
}

/** A backtick run longer than any inside the code. */
function fence(code: string, min: number): string {
    const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
    return "`".repeat(Math.max(min, longest + 1));
}

function normalize(text: string): string {
    return text.replace(/\s+/g, " ").trim();
}

function resolveHref(href: string, baseUrl?: string): string {
    if (!baseUrl) return href;
    return URL.parse(href, baseUrl)?.href ?? href;
}

function plainText(node: DomNode): string {
    if (isText(node)) return node.data;
    if (!isTag(node) || isSkipped(node)) return "";
    if (tagName(node) === "br") return " ";
    return node.children.map((child) => plainText(child)).join("");
}

function renderInline(nodes: DomNode[], baseUrl?: string): string {
    let out = "";
    for (const node of nodes) {
        if (isText(node)) {
            out += node.data.replace(/\s+/g, " ");
            continue;
        }
        if (!isTag(node) || isSkipped(node)) continue;
        const tag = tagName(node);
        if (tag === "br") {
            out += " ";
            continue;
        }
        if (tag === "img") continue;
        if (tag === "code") {
            const code = normalize(plainText(node));
            if (code) {
                const ticks = fence(code, 1);
                const pad = ticks.length > 1 ? " " : "";
                out += `${ticks}${pad}${code}${pad}${ticks}`;
            }
            continue;
        }
        if (tag === "a") {
            const href = node.attribs.href?.trim();
            const label = normalize(renderInline(node.children, baseUrl));
            if (!label) continue;
            out += href ? `[${label}](${resolveHref(href, baseUrl)})` : label;
            continue;
        }
        if (tag === "strong" || tag === "b") {
            out += wrap(renderInline(node.children, baseUrl), "**");
            continue;
        }
        if (tag === "em" || tag === "i") {
            out += wrap(renderInline(node.children, baseUrl), "*");
            continue;
        }
        const inner = renderInline(node.children, baseUrl);
        // Blocks flattened into a line (table cells, link labels) still separate words.
        out += BLOCK_TAGS.has(tag) ? ` ${inner} ` : inner;
    }
    return out;
}

function renderCardLink($: CheerioAPI, anchor: TagNode, baseUrl?: string): string | undefined {
    const href = anchor.attribs.href?.trim();
    if (!href) return undefined;
    const el = $(anchor as Parameters<CheerioAPI>[0]);
    const heading = el.find("h1, h2, h3, h4, h5, h6").first();
    if (!heading.length) return undefined;
    const title = normalize(plainText(heading[0] as DomNode));
    if (!title) return undefined;
    const desc = el.find("p").first();
    const summary = desc.length ? normalize(plainText(desc[0] as DomNode)) : "";
    const url = resolveHref(href, baseUrl);
    return summary ? `- [${title}](${url}): ${summary}` : `- [${title}](${url})`;
}

function renderList($: CheerioAPI, list: TagNode, baseUrl?: string): string {
    const ordered = tagName(list) === "ol";
    const start = Number.parseInt(list.attribs.start ?? "", 10);
    let index = Number.isNaN(start) ? 1 : start;
    const items: string[] = [];
    for (const child of list.children) {
        if (!isTag(child) || tagName(child) !== "li" || isSkipped(child)) continue;
        const prefix = ordered ? `${index++}. ` : "- ";
        const blocks = renderBlocks($, child.children, baseUrl);
        // A card already renders as a list item; don't nest it in another one.
        if (blocks.length === 1 && !child.children.some((c) => isTag(c) && /^[uo]l$/.test(c.name)))
            blocks[0] = blocks[0]!.replace(/^- (?=\[)/, "");
        // A nested list directly after a line of text keeps the list tight.
        const content = blocks.reduce(
            (text, block) =>
                !text ? block : `${text}${/^(?:- |\d+\. )/.test(block) ? "\n" : "\n\n"}${block}`,
            "",
        );
        if (content)
            items.push(prefix + content.replace(/\n(?=[^\n])/g, `\n${" ".repeat(prefix.length)}`));
    }
    return items.join("\n");
}

function renderTable($: CheerioAPI, table: TagNode, baseUrl?: string): string {
    const rows = $(table as Parameters<CheerioAPI>[0])
        .find("tr")
        .toArray() as DomNode[];
    if (!rows.length) return "";
    const matrix = rows.map((row) =>
        (hasChildren(row) ? row.children : [])
            .filter((cell): cell is TagNode => isTag(cell) && /^t[hd]$/.test(tagName(cell)))
            .map((cell) => normalize(renderInline(cell.children, baseUrl)).replaceAll("|", "\\|")),
    );
    const cols = Math.max(...matrix.map((row) => row.length));
    if (!cols) return "";
    const pad = (row: string[]) => [...row, ...Array<string>(cols - row.length).fill("")];
    const header = pad(matrix[0]!);
    return [
        `| ${header.join(" | ")} |`,
        `| ${header.map(() => "---").join(" | ")} |`,
        ...matrix.slice(1).map((row) => `| ${pad(row).join(" | ")} |`),
    ].join("\n");
}

function renderCodeBlock($: CheerioAPI, pre: TagNode): string {
    const codeEl = $(pre as Parameters<CheerioAPI>[0])
        .find("code")
        .first();
    const className = codeEl.attr("class") ?? "";
    const lang = className.match(/\blanguage-([a-z0-9_-]+)/i)?.[1] ?? "";
    const code = plainText((codeEl[0] ?? pre) as DomNode)
        .replace(/\r\n/g, "\n")
        .trimEnd();
    const ticks = fence(code, 3);
    return `${ticks}${lang}\n${code}\n${ticks}`;
}

function renderQuote(blocks: string[]): string | undefined {
    const inner = blocks.join("\n\n");
    if (!inner) return undefined;
    return inner
        .split("\n")
        .map((line) => (line ? `> ${line}` : ">"))
        .join("\n");
}

function renderBlocks($: CheerioAPI, nodes: DomNode[], baseUrl?: string): string[] {
    const blocks: string[] = [];
    let inline: DomNode[] = [];

    const flush = () => {
        if (!inline.length) return;
        // Adjacent elements without whitespace are usually spaced by CSS (flex, grid).
        const text = normalize(
            inline
                .map((node, i) => {
                    const glued = i > 0 && isTag(node) && isTag(inline[i - 1]!);
                    return (glued ? " " : "") + renderInline([node], baseUrl);
                })
                .join(""),
        );
        inline = [];
        if (text) blocks.push(text);
    };

    for (const node of nodes) {
        if (isText(node)) {
            inline.push(node);
            continue;
        }
        if (!isTag(node) || isSkipped(node)) continue;
        const tag = tagName(node);

        if (
            tag === "a" &&
            $(node as Parameters<CheerioAPI>[0]).find("h1, h2, h3, h4, h5, h6, p").length > 0
        ) {
            flush();
            const card =
                renderCardLink($, node, baseUrl) ?? normalize(renderInline([node], baseUrl));
            if (card) blocks.push(card);
            continue;
        }

        if (!BLOCK_TAGS.has(tag)) {
            inline.push(node);
            continue;
        }

        flush();

        if (tag === "hr") {
            blocks.push("---");
        } else if (/^h[1-6]$/.test(tag)) {
            const text = normalize(renderInline(node.children, baseUrl));
            if (text) blocks.push(`${"#".repeat(Number(tag[1]))} ${text}`);
        } else if (tag === "pre") {
            blocks.push(renderCodeBlock($, node));
        } else if (tag === "table") {
            const table = renderTable($, node, baseUrl);
            if (table) blocks.push(table);
        } else if (tag === "ul" || tag === "ol") {
            const list = renderList($, node, baseUrl);
            if (list) blocks.push(list);
        } else if (tag === "blockquote" || tag === "aside") {
            const quote = renderQuote(renderBlocks($, node.children, baseUrl));
            if (quote) blocks.push(quote);
        } else if (tag === "summary") {
            const parts = node.children
                .map((child) => normalize(renderInline([child], baseUrl)))
                .filter(Boolean);
            if (parts.length) blocks.push(parts.join(" "));
        } else if (tag === "p" || tag === "small") {
            const text = normalize(renderInline(node.children, baseUrl));
            if (text) blocks.push(text);
        } else if (tag === "figcaption") {
            const text = normalize(renderInline(node.children, baseUrl));
            if (text) blocks.push(`*${text}*`);
        } else {
            blocks.push(...renderBlocks($, node.children, baseUrl));
        }
    }

    flush();
    return blocks;
}

export function toMarkdown($: CheerioAPI): string {
    const title = normalize($("title").first().text());
    const description = normalize($('meta[name="description" i]').first().attr("content") ?? "");
    const rawCanonical = $('link[rel~="canonical" i][href]').first().attr("href");
    const parsedCanonical = rawCanonical ? URL.parse(rawCanonical) : null;
    const url =
        parsedCanonical && /^https?:$/.test(parsedCanonical.protocol)
            ? parsedCanonical.href
            : undefined;

    const frontmatter = [
        ...(title ? [`title: ${JSON.stringify(title)}`] : []),
        ...(description ? [`description: ${JSON.stringify(description)}`] : []),
        ...(url ? [`url: ${JSON.stringify(url)}`] : []),
    ];

    const root = ($("main").first()[0] ?? $("body").first()[0] ?? $.root()[0]) as
        | DomNode
        | undefined;
    const blocks = root && hasChildren(root) ? renderBlocks($, root.children, url) : [];
    const body = blocks.join("\n\n");

    if (!frontmatter.length) return `${body}\n`;
    return `---\n${frontmatter.join("\n")}\n---\n\n${body}\n`;
}

export async function writeMarkdown(
    dir: string,
    pages: { page: string; $: CheerioAPI }[],
): Promise<void> {
    for (const { page, $ } of pages) {
        const outName = page.replace(/\.html$/i, ".md");
        const file = join(dir, outName);
        if (existsSync(file)) throw new Error(`Cannot enable --markdown with public/${outName}`);
        await writeFile(file, toMarkdown($));
    }
}
