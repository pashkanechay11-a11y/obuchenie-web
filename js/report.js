// Report Markdown builder, .md download, A4 Cyrillic PDF print/export, and Cheat Sheet PDF
window.LabLingoReport = (function () {
  function formatDate() {
    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${d}.${m}.${now.getFullYear()}`;
  }

  function buildSafeFileName(course, settings, ext) {
    const surname = (settings.studentName || 'Student').trim().split(/\s+/)[0] || 'Student';
    const grp = (settings.studentGroup || '').trim();
    const cleaned = `${course.subject}_${surname}_${grp}`.replace(/[^a-zA-Z0-9а-яА-ЯёЁ_-]+/g, '_');
    return `Report_${cleaned}.${ext}`;
  }

  function buildMarkdownReport(course, settings) {
    const dateStr = formatDate();
    const lines = [];

    lines.push(`# ${course.workType}: ${course.title}`);
    lines.push('');
    lines.push(`- **Университет:** ${course.university || '—'}`);
    lines.push(`- **Дисциплина:** ${course.subject}`);
    lines.push(`- **Студент:** ${settings.studentName || '—'}`);
    lines.push(`- **Группа:** ${settings.studentGroup || '—'}`);
    lines.push(`- **Дата:** ${dateStr}`);
    lines.push('');

    lines.push('## 1. Цель и краткие теоретические сведения');
    lines.push(course.description || '');
    if (course.manualSummary && course.manualSummary.trim()) {
      lines.push('');
      lines.push(course.manualSummary.trim());
    }
    lines.push('');

    if (course.protocol) {
      const p = course.protocol;
      lines.push('## 2. Исходные данные и протокол измерений');
      const metaEntries = Object.entries(p.metadata || {});
      if (metaEntries.length) {
        metaEntries.forEach(([k, v]) => lines.push(`- **${k}:** ${v}`));
        lines.push('');
      }
      if (p.headers && p.headers.length) {
        lines.push('| ' + p.headers.join(' | ') + ' |');
        lines.push('| ' + p.headers.map(() => '---').join(' | ') + ' |');
        (p.rows || []).forEach((row) => lines.push('| ' + row.join(' | ') + ' |'));
        lines.push('');
      }
      if (p.notes && p.notes.trim()) {
        lines.push(`**Примечания протокола:** ${p.notes.trim()}`);
        lines.push('');
      }
    }

    lines.push('## 3. Ход выполнения работы и расчёты');
    (course.labSteps || []).forEach((step) => {
      lines.push(`### Шаг ${step.order}. ${step.title}`);
      lines.push(step.description || '');
      if (step.formula && step.formula.trim()) {
        lines.push('');
        lines.push(`**Формула / ориентир:** \`${step.formula}\``);
      }
      lines.push('');
      if (step.userAnswer && step.userAnswer.trim()) {
        lines.push('**Выполнение:**');
        lines.push(step.userAnswer.trim());
      } else {
        lines.push('_Шаг пока не заполнен._');
      }
      lines.push('');
    });

    lines.push('## 4. Выводы');
    if (course.reportConclusion && course.reportConclusion.trim()) {
      lines.push(course.reportConclusion.trim());
    } else {
      lines.push(
        `В ходе выполнения работы изучены основные теоретические положения дисциплины «${course.subject}», обработаны данные протокола и выполнены требуемые расчёты/задания.`
      );
    }
    lines.push('');

    if (course.reportRequirements && course.reportRequirements.length) {
      lines.push('## 5. Проверка требований методички');
      course.reportRequirements.forEach((req) => {
        lines.push(`- [${req.isChecked ? 'x' : ' '}] ${req.title}`);
      });
    }

    return lines.join('\n');
  }

  function downloadMarkdown(course, settings) {
    const md = buildMarkdownReport(course, settings);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildSafeFileName(course, settings, 'md');
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function printHtml(html, docTitle) {
    const container = document.getElementById('print-report');
    container.innerHTML = html;
    const prevTitle = document.title;
    document.title = docTitle;
    window.print();
    setTimeout(() => { document.title = prevTitle; }, 500);
  }

  function exportPdf(course, settings) {
    const esc = window.LabLingoMarkdown.escapeHtml;
    const dateStr = formatDate();
    const p = course.protocol;
    let html = `
      <div class="print-univ">${esc(course.university || 'ОТЧЁТ ПО РАБОТЕ')}</div>
      <h1>${esc(course.workType.toUpperCase())}<br/>${esc(course.title)}</h1>
      <div style="text-align:center; margin-bottom:10pt;">Дисциплина: ${esc(course.subject)}</div>
      <div class="print-meta-box">
        <span><strong>Студент:</strong> ${esc(settings.studentName || '—')}</span>
        <span><strong>Группа:</strong> ${esc(settings.studentGroup || '—')}</span>
        <span><strong>Дата:</strong> ${esc(dateStr)}</span>
      </div>
      <h2>1. Цель работы и теоретическая база</h2>
      <p>${esc(course.description || '')}</p>
      ${course.manualSummary ? window.LabLingoMarkdown.render(course.manualSummary) : ''}
    `;

    if (p) {
      html += `<h2>2. Протокол и исходные данные</h2>`;
      const metaEntries = Object.entries(p.metadata || {});
      if (metaEntries.length) {
        html += `<p>${metaEntries.map(([k, v]) => `<strong>${esc(k)}:</strong> ${esc(v)}`).join(' &nbsp;|&nbsp; ')}</p>`;
      }
      if (p.headers && p.headers.length && p.rows && p.rows.length) {
        html += `<table><thead><tr>${p.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>`;
        p.rows.forEach((row) => {
          html += `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`;
        });
        html += `</tbody></table>`;
      }
      if (p.notes) html += `<p><em>${esc(p.notes)}</em></p>`;
    }

    html += `<h2>3. Выполнение заданий и расчёты</h2>`;
    (course.labSteps || []).forEach((step) => {
      html += `<p><strong>Шаг ${step.order}. ${esc(step.title)}</strong></p>`;
      if (step.formula) html += `<p style="font-family:monospace; font-size:10pt;">Формула: ${esc(step.formula)}</p>`;
      html += `<div class="print-step-box">${esc(step.userAnswer?.trim() || '[Шаг не заполнен]')}</div>`;
    });

    html += `<h2>4. Выводы</h2>`;
    html += `<p style="white-space:pre-wrap;">${esc(course.reportConclusion?.trim() || 'Выводы не заполнены.')}</p>`;

    printHtml(html, buildSafeFileName(course, settings, 'pdf').replace(/\.pdf$/, ''));
  }

  function exportCheatSheet(course) {
    const esc = window.LabLingoMarkdown.escapeHtml;
    let html = `
      <div class="print-univ">${esc(course.subject)}</div>
      <h1>Шпаргалка: ${esc(course.title)}</h1>
      <hr/>
    `;
    (course.defenseQuestions || []).forEach((q, idx) => {
      html += `
        <div style="margin-bottom:10pt; page-break-inside:avoid;">
          <div style="font-weight:bold;">${idx + 1}. ${esc(q.question)}</div>
          <div style="margin-top:3pt; white-space:pre-wrap;">${esc(q.modelAnswer)}</div>
        </div>
      `;
    });
    const safe = `CheatSheet_${course.subject}`.replace(/[^a-zA-Z0-9а-яА-ЯёЁ_-]+/g, '_');
    printHtml(html, safe);
  }

  return {
    buildMarkdownReport,
    downloadMarkdown,
    exportPdf,
    exportCheatSheet,
  };
})();
