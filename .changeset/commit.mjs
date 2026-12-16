// Commit messages for `changeset add` and `changeset version`.
export async function getAddMessage(changeset) {
    return `docs(changeset): ${changeset.summary}`;
}

export async function getVersionMessage(releasePlan) {
    const releases = releasePlan.releases.filter((r) => r.type !== "none");
    const notes = releasePlan.changesets.map((c) => `- ${c.summary.trim().split("\n")[0]}`);
    return `chore(release): ${releases.map((r) => `${r.name}@${r.newVersion}`).join(", ")}\n\n${notes.join("\n")}\n`;
}
