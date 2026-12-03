import { Marked, type Tokens } from "marked";

export const allowedLink = (url: string) => /^(?:https?:\/\/|mailto:)/i.test(url);

function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const markdown = new Marked({
  renderer: {
    html: ({ text }) => escapeHtml(text),
    link(token) {
      return allowedLink(token.href) ? false : this.parser.parseInline(token.tokens);
    },
    image(token) {
      const label = escapeHtml(token.text || token.href);
      return allowedLink(token.href) ? `<a href="${escapeHtml(token.href)}">${label}</a>` : label;
    },
    checkbox: () => "",
    listitem(item) {
      if (!item.task) return false;
      return `<li data-type="taskItem" data-checked="${Boolean(item.checked)}">${this.parser.parse(item.tokens)}</li>`;
    },
    list(list) {
      if (!list.items.some((item) => item.task)) return false;
      // The editor uses different nodes for task lists and ordinary lists.
      const groups: { start: number; items: Tokens.ListItem[] }[] = [];
      list.items.forEach((item, index) => {
        const group = groups.at(-1);
        if (group && group.items[0].task === item.task) group.items.push(item);
        else groups.push({ start: Number(list.start) + index, items: [item] });
      });
      return groups.map(({ start, items }) => {
        if (items[0].task) {
          return `<ul data-type="taskList">${items.map((item) => this.listitem(item)).join("")}</ul>`;
        }
        return this.list({ ...list, start, items });
      }).join("");
    },
  },
});

const formatting = new Set([
  "heading", "blockquote", "list", "table", "code", "hr", "strong", "em", "del", "codespan", "br",
  "image", "escape",
]);

export function markdownToHtml(source: string, detectFormatting = false) {
  if (!source.trim()) return null;
  const tokens = markdown.lexer(source.replace(/^\uFEFF/, ""));
  if (detectFormatting) {
    let hasFormatting = false;
    markdown.walkTokens(tokens, (token) => {
      if (formatting.has(token.type) || (token.type === "link" && /^[\[<]/.test(token.raw))) {
        hasFormatting = true;
      }
    });
    if (!hasFormatting) return null;
  }
  return markdown.parser(tokens);
}
