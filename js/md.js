// Tiny markdown renderer: headings, bold/italic, inline code, fenced code (with light C++
// highlighting), tables, lists, blockquotes/callouts, hr, paragraphs. No dependencies.
(function () {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const CPP_KW = /\b(int|long|float|double|char|bool|void|unsigned|short|struct|return|if|else|for|while|do|break|continue|using|namespace|std|include|const|true|false|ifstream|ofstream|fstream|cin|cout|endl|switch|case|default|sizeof|auto)\b/g;
  const PS_KW = /(citește|citeşte|scrie|dacă|atunci|altfel|cât timp|pentru|execută|repetă|până când|și|sau|not)/g;

  function highlight(code, lang) {
    // tokenise strings/comments first so keywords inside them are not coloured
    const out = [];
    const re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#\s*include[^\n]*)/g;
    let last = 0, m;
    while ((m = re.exec(code))) {
      out.push(kw(code.slice(last, m.index), lang));
      const t = m[0];
      if (t.startsWith("//") || t.startsWith("/*")) out.push('<span class="t-com">' + esc(t) + "</span>");
      else if (t.startsWith("#")) out.push('<span class="t-pre">' + esc(t) + "</span>");
      else out.push('<span class="t-str">' + esc(t) + "</span>");
      last = re.lastIndex;
    }
    out.push(kw(code.slice(last), lang));
    return out.join("");
  }
  function kw(s, lang) {
    s = esc(s);
    if (lang === "cpp" || lang === "c" || lang === "c++" || lang === "")
      s = s.replace(CPP_KW, '<span class="t-kw">$1</span>');
    s = s.replace(PS_KW, '<span class="t-kw">$1</span>');
    s = s.replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="t-num">$1</span>');
    return s;
  }

  function inline(s) {
    // protect inline code
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return "\u0000" + (codes.length - 1) + "\u0000"; });
    // protect LaTeX ($$...$$ and $...$) so _ * \ are not formatted; KaTeX renders it later
    const maths = [];
    s = s.replace(/\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g, (m) => { maths.push(m); return "\u0001" + (maths.length - 1) + "\u0001"; });
    s = esc(s);
    s = s.replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>");
    s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, "$1<em>$2</em>");
    s = s.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/\u0001(\d+)\u0001/g, (_, i) => esc(maths[+i]));
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => "<code>" + esc(codes[+i]) + "</code>");
    return s;
  }

  function table(lines) {
    const rows = lines.filter((l) => !/^\|?\s*:?-{2,}/.test(l.replace(/\|/g, "").trim() ? l : "---"))
      .filter((l) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(l));
    const cells = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => inline(c.trim()));
    let h = '<div class="tbl"><table><thead><tr>' + cells(rows[0]).map((c) => "<th>" + c + "</th>").join("") + "</tr></thead><tbody>";
    for (const r of rows.slice(1)) h += "<tr>" + cells(r).map((c) => "<td>" + c + "</td>").join("") + "</tr>";
    return h + "</tbody></table></div>";
  }

  function render(src) {
    if (!src) return "";
    const lines = src.replace(/\r/g, "").split("\n");
    let html = "", i = 0, para = [];
    const flush = () => { if (para.length) { html += "<p>" + inline(para.join(" ")) + "</p>"; para = []; } };
    while (i < lines.length) {
      let l = lines[i];
      const fence = l.match(/^\s*```(\w*)/);
      if (fence) {
        flush();
        const lang = fence[1].toLowerCase();
        const buf = [];
        i++;
        while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
        i++;
        html += '<pre class="code"><code>' + highlight(buf.join("\n"), lang) + "</code></pre>";
        continue;
      }
      if (/^\s*$/.test(l)) { flush(); i++; continue; }
      const hm = l.match(/^(#{1,6})\s+(.*)$/);
      if (hm) { flush(); const n = Math.min(6, hm[1].length + 1); html += `<h${n}>${inline(hm[2])}</h${n}>`; i++; continue; }
      if (/^\s*(---|\*\*\*)\s*$/.test(l)) { flush(); html += "<hr>"; i++; continue; }
      if (/^\s*\|.*\|\s*$/.test(l)) {
        flush();
        const buf = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) buf.push(lines[i++]);
        html += table(buf);
        continue;
      }
      if (/^\s*>/.test(l)) {
        flush();
        const buf = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
        let cls = "quote", title = "";
        const cm = buf[0] && buf[0].match(/^\[!(\w+)\]\s*(.*)$/);
        if (cm) { cls = "callout " + cm[1].toLowerCase(); title = cm[2]; buf.shift(); }
        html += `<blockquote class="${cls}">` + (title ? `<div class="callout-t">${inline(title)}</div>` : "") + render(buf.join("\n")) + "</blockquote>";
        continue;
      }
      if (/^\s*([-*+]|\d+\.)\s+/.test(l)) {
        flush();
        const ordered = /^\s*\d+\./.test(l);
        const items = [];
        while (i < lines.length && (/^\s*([-*+]|\d+\.)\s+/.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
          const cur = lines[i];
          if (/^\s*([-*+]|\d+\.)\s+/.test(cur) && !/^\s{2,}/.test(cur)) items.push(cur.replace(/^\s*([-*+]|\d+\.)\s+/, ""));
          else if (/^\s{2,}([-*+]|\d+\.)\s+/.test(cur)) items[items.length - 1] += "\n" + cur.trim();
          else items[items.length - 1] += "\n" + cur.trim();
          i++;
          // allow fenced code inside list items
          if (i < lines.length && /^\s*```/.test(lines[i])) {
            const buf = [lines[i++]];
            while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
            if (i < lines.length) buf.push(lines[i++]);
            items[items.length - 1] += "\n" + buf.join("\n");
          }
        }
        const tag = ordered ? "ol" : "ul";
        html += `<${tag}>` + items.map((t) => {
          const [first, ...rest] = t.split("\n");
          const sub = rest.join("\n");
          const subHtml = sub ? (/^([-*+]|\d+\.)\s/.test(sub) ? render(sub) : render(sub)) : "";
          return "<li>" + inline(first) + subHtml + "</li>";
        }).join("") + `</${tag}>`;
        continue;
      }
      para.push(l.trim());
      i++;
    }
    flush();
    return html;
  }
  window.MD = { render, inline, esc };
})();
