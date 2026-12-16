import { readFile } from "node:fs/promises";
import postcss from "postcss";

import { fallbackDescriptors, fontMetrics, localFallbacks } from "./font-metrics.js";

const unquote = (name: string) => name.trim().replace(/^(["'])(.*)\1$/, "$2");

/** Warn about blocking @font-face rules and optionally add metric-adjusted local fallbacks. */
export async function fallbackFaces(
    css: string,
    fonts: Map<string, string>,
    options: { generate: boolean; warn: (family: string) => void },
): Promise<string> {
    const root = postcss.parse(css);
    const faces = new Map<string, string>();
    root.walkAtRules(/^font-face$/i, (rule) => {
        let family = "";
        let display = false;
        let file: string | undefined;
        rule.walkDecls((decl) => {
            const prop = decl.prop.toLowerCase();
            if (prop === "font-family") family = unquote(decl.value);
            if (prop === "font-display") display = true;
            if (prop === "src")
                for (const [, placeholder] of decl.value.matchAll(/url\("([^"]*)"\)/gi))
                    file ??= fonts.get(placeholder!);
        });
        if (!family) return;
        if (!display) options.warn(family);
        const weight = rule.nodes?.find(
            (node) => node.type === "decl" && node.prop.toLowerCase() === "font-weight",
        );
        const regular = !weight || /^(?:normal|400)$/.test((weight as postcss.Declaration).value);
        if (file && (regular || !faces.has(family.toLowerCase())))
            faces.set(family.toLowerCase(), file);
    });
    if (!options.generate || !faces.size) return css;

    const added = new Set<string>();
    const metrics = new Map<string, ReturnType<typeof fontMetrics>>();
    const lists: { decl: postcss.Declaration; families: string[]; name: string }[] = [];
    root.walkDecls(/^font(?:-family)?$/i, (decl) => {
        if (decl.parent?.type === "atrule" && (decl.parent as postcss.AtRule).name === "font-face")
            return;
        const families = decl.value.split(",");
        let name = unquote(families[0]!);
        // In the font shorthand the first family follows the size; minifiers drop its quotes.
        if (decl.prop.toLowerCase() === "font") {
            const segment = families[0]!.trim().toLowerCase();
            const match = [...faces.keys()].find((face) =>
                [face, `"${face}"`, `'${face}'`].some(
                    (form) =>
                        segment.endsWith(form) && /[\s/]/.test(segment.at(-form.length - 1) ?? ""),
                ),
            );
            if (!match) return;
            name = unquote(
                families[0]!.trim().slice(-match.length - (/["']$/.test(segment) ? 2 : 0)),
            );
        }
        const family = name.toLowerCase();
        if (!faces.has(family)) return;
        if (families.some((value) => /\bfallback$/i.test(unquote(value)))) return;
        lists.push({ decl, families, name });
    });
    for (const { decl, families, name } of lists) {
        const family = name.toLowerCase();
        if (!metrics.has(family))
            metrics.set(family, fontMetrics(await readFile(faces.get(family)!)));
        const font = metrics.get(family);
        if (!font) continue;
        const generics = families.slice(1).map((value) => unquote(value).toLowerCase());
        const kind = generics.includes("monospace")
            ? "mono"
            : generics.includes("serif") && !generics.includes("sans-serif")
              ? "serif"
              : "sans";
        const local = localFallbacks[kind];
        const fallback = `${name} Fallback`;
        families[0] = `${families[0]},"${fallback}"`;
        decl.value = families.join(",");
        if (added.has(fallback)) continue;
        added.add(fallback);
        const descriptors = Object.entries(fallbackDescriptors(font, local))
            .map(([prop, value]) => `${prop}:${value}`)
            .join(";");
        const face = postcss.parse(
            `@font-face{font-family:"${fallback}";src:local("${local.name}");${descriptors}}`,
        ).nodes;
        // @import must stay ahead of every other rule, or browsers ignore it.
        let leading = -1;
        for (const [index, node] of root.nodes.entries()) {
            const statement =
                node.type === "atrule" &&
                /^(?:charset|import|layer)$/i.test(node.name) &&
                !node.nodes;
            if (statement) leading = index;
            else if (node.type !== "comment") break;
        }
        if (leading < 0) root.prepend(face);
        else root.nodes[leading]!.after(face);
    }
    return root.toString();
}
