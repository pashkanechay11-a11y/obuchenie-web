// Safe zero-dependency Markdown renderer matching Flutter SimpleMarkdownView
window.LabLingoMarkdown = (function () {
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatInline(raw) {
    let s = escapeHtml(raw);
    // Inline code
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    // Bold
    s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    // Italic
    s = s.replace(/(^|\s)_([^_]+)_(\s|[.,!?]|$)/g, '$1<em>$2</em>$3');
    return s;
  }

  function render(md) {
    if (!md) return '';
    const lines = String(md).split(/\r?\n/);
    const out = [];
    let inCode = false;
    let codeBuf = [];
    let inList = false;
    let inTable = false;
    let tableRows = [];

    function flushList() {
      if (inList) {
        out.push('</ul>');
        inList = false;
      }
    }

    function flushTable() {
      if (!inTable) return;
      if (tableRows.length > 0) {
        let html = '<table><thead><tr>';
        tableRows[0].forEach((cell) => {
          html += '<th>' + formatInline(cell) + '</th>';
        });
        html += '</tr></thead><tbody>';
        for (let i = 1; i < tableRows.length; i++) {
          const row = tableRows[i];
          if (row.every((c) => /^[-:\s]+$/.test(c))) continue;
          html += '<tr>';
          row.forEach((cell) => {
            html += '<td>' + formatInline(cell) + '</td>';
          });
          html += '</tr>';
        }
        html += '</tbody></table>';
        out.push(html);
      }
      inTable = false;
      tableRows = [];
    }

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (trimmed.startsWith('```')) {
        flushList();
        flushTable();
        if (inCode) {
          out.push('<pre><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>');
          codeBuf = [];
          inCode = false;
        } else {
          inCode = true;
        }
        continue;
      }

      if (inCode) {
        codeBuf.push(rawLine);
        continue;
      }

      // Markdown table row
      if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
        flushList();
        inTable = true;
        const cells = trimmed
          .slice(1, -1)
          .split('|')
          .map((c) => c.trim());
        tableRows.push(cells);
        continue;
      } else {
        flushTable();
      }

      if (!trimmed) {
        flushList();
        continue;
      }

      if (trimmed.startsWith('### ')) {
        flushList();
        out.push('<h3>' + formatInline(trimmed.slice(4)) + '</h3>');
      } else if (trimmed.startsWith('## ')) {
        flushList();
        out.push('<h2>' + formatInline(trimmed.slice(3)) + '</h2>');
      } else if (trimmed.startsWith('# ')) {
        flushList();
        out.push('<h1>' + formatInline(trimmed.slice(2)) + '</h1>');
      } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        if (!inList) {
          out.push('<ul>');
          inList = true;
        }
        out.push('<li>' + formatInline(trimmed.slice(2)) + '</li>');
      } else {
        flushList();
        out.push('<p>' + formatInline(rawLine) + '</p>');
      }
    }

    flushList();
    flushTable();
    if (inCode && codeBuf.length) {
      out.push('<pre><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>');
    }

    return '<div class="md-view">' + out.join('') + '</div>';
  }

  return { render, escapeHtml };
})();
