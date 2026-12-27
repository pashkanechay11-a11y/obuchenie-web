// LabLingo Web (Liquid Glass Edition) — Full UI Controller & Overlays
(function () {
  const Store = window.LabLingoStore;
  const Study = window.LabLingoStudy;
  const AI = window.LabLingoAI;
  const MD = window.LabLingoMarkdown;
  const Report = window.LabLingoReport;
  const esc = MD.escapeHtml;

  const ui = {
    activeTab: 'learn', // 'learn' | 'lab' | 'defense' | 'library'
    defenseSubTab: 0, // 0 = Q&A trainer, 1 = AI Tutor chat
    onlyToday: false,
    onlyUnlearned: false,
    shuffledOrder: null, // null or array of question ids
    expandedSteps: {},
    shownStepHints: {},
    checkingSteps: {},
    scanningProtocol: false,
    revealedDefense: {},
    gradingDefense: {},
    sendingChat: false,
  };

  function showToast(msg) {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function darkenHex(hex, amount = 0.14) {
    const clean = String(hex || '#58CC02').replace('#', '');
    if (clean.length !== 6) return '#46A302';
    const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - amount)));
    const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - amount)));
    const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - amount)));
    return `rgb(${r}, ${g}, ${b})`;
  }

  function hexAlpha(hex, alpha) {
    const clean = String(hex || '#58CC02').replace('#', '');
    if (clean.length !== 6) return `rgba(88, 204, 2, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  // ===== Web Speech API Voice Dictation Helper =====
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let activeRecognition = null;

  function bindVoiceButton(btn, textarea, onUpdate) {
    if (!btn || !textarea) return;
    if (!SpeechRec) {
      btn.style.display = 'none';
      return;
    }
    btn.addEventListener('click', () => {
      if (activeRecognition) {
        activeRecognition.stop();
        return;
      }
      const rec = new SpeechRec();
      rec.lang = 'ru-RU';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      activeRecognition = rec;
      btn.classList.add('recording');
      btn.textContent = '⏹️ Слушаю...';

      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          textarea.value = textarea.value.trim() ? `${textarea.value.trim()} ${transcript}` : transcript;
          if (onUpdate) onUpdate(textarea.value);
        }
      };
      rec.onerror = (e) => {
        if (e.error !== 'aborted') showToast('Голосовой ввод недоступен: ' + e.error);
      };
      rec.onend = () => {
        activeRecognition = null;
        btn.classList.remove('recording');
        btn.textContent = '🎙️ Продиктовать';
      };
      try {
        rec.start();
      } catch {
        activeRecognition = null;
        btn.classList.remove('recording');
        btn.textContent = '🎙️ Продиктовать';
      }
    });
  }

  function setTab(tab) {
    ui.activeTab = tab;
    document.body.dataset.accent = tab;
    document.querySelectorAll('.nav-item, .bnav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // ===== Top Frosted Bar =====
  function renderTopBar() {
    const bar = document.getElementById('top-bar');
    const course = Store.getActiveCourse();
    const { progress } = Store.getState();

    // Update Defense/Exam label dynamically
    const defLabel = Store.isExam(course) ? 'Экзамен' : 'Защита';
    document.querySelectorAll('[data-defense-label]').forEach((el) => {
      el.textContent = defLabel;
    });

    if (!course) {
      bar.innerHTML = `<div class="top-bar-inner"><strong>LabLingo</strong></div>`;
      return;
    }

    bar.innerHTML = `
      <div class="top-bar-inner">
        <button id="course-switch-btn" class="course-switcher-btn"
          style="background:${hexAlpha(course.colorHex, 0.13)}; border-color:${hexAlpha(course.colorHex, 0.45)};">
          <span class="cs-emoji">${esc(course.emoji)}</span>
          <span class="cs-meta">
            <div class="cs-subject" style="color:${esc(course.colorHex)}">${esc(course.subject)}</div>
            <div class="cs-title">${esc(course.title)}</div>
          </span>
          <span class="cs-arrow">▼</span>
        </button>
        <div class="stats-row">
          <span class="stat-chip streak" title="Ударный режим (дней подряд)">🔥 ${progress.streakDays}</span>
          <span class="stat-chip xp" title="Опыт (XP)">⚡ ${progress.xp}</span>
          <button id="hearts-btn" class="stat-chip hearts clickable" title="Нажмите, чтобы восстановить сердца">
            ❤️ ${progress.hearts}
          </button>
        </div>
      </div>
    `;

    document.getElementById('course-switch-btn')?.addEventListener('click', openCourseSwitcherModal);
    document.getElementById('hearts-btn')?.addEventListener('click', () => {
      const p = Store.getState().progress;
      if (p.hearts < p.maxHearts) {
        Store.refillHearts();
        showToast('Сердца восстановлены ❤️');
      } else {
        showToast('У вас максимум сердец ❤️');
      }
    });
  }

  function render() {
    renderTopBar();
    const main = document.getElementById('main-content');
    if (ui.activeTab === 'learn') renderLearnTab(main);
    else if (ui.activeTab === 'lab') renderLabTab(main);
    else if (ui.activeTab === 'defense') renderDefenseTab(main);
    else if (ui.activeTab === 'library') renderLibraryTab(main);
  }

  // ===== TAB 1: Learn Path (Путь) =====
  function renderLearnTab(container) {
    const course = Store.getActiveCourse();
    if (!course) {
      container.innerHTML = `
        <div style="text-align:center; padding:60px 16px;">
          <button id="empty-import-btn" class="duo-btn">📄 Загрузить первую методичку</button>
        </div>`;
      document.getElementById('empty-import-btn')?.addEventListener('click', openImportOverlay);
      return;
    }

    const doneIds = Store.getState().progress.completedLessonIds;
    const allLessons = (course.units || []).flatMap((u) => u.lessons || []);
    let currentLessonId = null;
    for (const l of allLessons) {
      if (!doneIds.includes(l.id)) {
        currentLessonId = l.id;
        break;
      }
    }

    const total = Store.totalLessons(course);
    const completed = Store.completedLessonsCount(course);
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

    let html = `
      <div class="duo-card course-progress-banner">
        <div class="cpb-top">
          <div class="cpb-desc">${esc(course.description)}</div>
          <div class="cpb-pill">${completed} / ${total}</div>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${pct}%; background:${esc(course.colorHex)};"></div>
        </div>
        <div class="cpb-sub">
          ${Store.isExam(course)
            ? `Вопросов к экзамену: ${(course.defenseQuestions || []).length}`
            : `Шагов лабы выполнено: ${Store.completedLabStepsCount(course)} из ${(course.labSteps || []).length}`}
        </div>
      </div>
    `;

    (course.units || []).forEach((unit, uIdx) => {
      const uColor = unit.colorHex || course.colorHex || '#58CC02';
      const uDark = darkenHex(uColor, 0.16);
      html += `
        <div class="unit-banner" style="background:${esc(uColor)}; box-shadow:0 4px 0 ${uDark};">
          <div>
            <div class="unit-kicker">РАЗДЕЛ ${uIdx + 1}</div>
            <div class="unit-title">${esc(unit.title)}</div>
            ${unit.description ? `<div class="unit-desc">${esc(unit.description)}</div>` : ''}
          </div>
          <div class="unit-icon-box">📖</div>
        </div>
        <div class="winding-path">
      `;

      (unit.lessons || []).forEach((lesson, lIdx) => {
        const isDone = doneIds.includes(lesson.id);
        const isCurrent = lesson.id === currentLessonId;
        const offsetX = Math.round(Math.sin(lIdx * 1.15) * 64);

        const nodeBg = isDone ? '#FFC800' : (isCurrent ? uColor : hexAlpha(uColor, 0.82));
        const nodeLip = isDone ? '#E5A900' : darkenHex(uColor, 0.18);
        const ring = isCurrent
          ? `box-shadow: 0 6px 0 ${nodeLip}, 0 0 0 7px ${hexAlpha(uColor, 0.28)};`
          : `box-shadow: 0 6px 0 ${nodeLip};`;

        const icons = { theory: '📖', practice: '🏋️', labStep: '🧪', defense: '🎓' };
        const icon = isDone ? '⭐' : (icons[lesson.type] || '📖');

        html += `
          <div class="lesson-node-wrap" style="transform:translateX(${offsetX}px);">
            ${isCurrent ? `<div class="start-bubble" style="color:${esc(uColor)}; border-color:${esc(uColor)};">НАЧАТЬ</div>` : ''}
            <button class="lesson-circle" data-lesson-id="${esc(lesson.id)}" style="background:${nodeBg}; ${ring}" title="${esc(lesson.title)}">
              ${icon}
            </button>
            <div class="lesson-meta">
              <div class="lesson-title">${esc(lesson.title)}</div>
              ${lesson.subtitle ? `<div class="lesson-sub">${esc(lesson.subtitle)}</div>` : ''}
            </div>
          </div>
        `;
      });

      html += `</div>`;
    });

    container.innerHTML = html;

    container.querySelectorAll('.lesson-circle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lid = btn.dataset.lessonId;
        const lesson = allLessons.find((l) => l.id === lid);
        if (lesson) openLessonOverlay(course, lesson);
      });
    });
  }

  // ===== TAB 2: Lab Workspace (Лаба) =====
  function renderLabTab(container) {
    const course = Store.getActiveCourse();
    if (!course) {
      container.innerHTML = `<div class="duo-card">Выберите или загрузите курс.</div>`;
      return;
    }

    if (Store.isExam(course)) {
      container.innerHTML = `
        <div class="duo-card" style="text-align:center; padding:36px 20px;">
          <div style="font-size:44px; margin-bottom:12px;">🎓</div>
          <div style="font-size:17px; font-weight:900; margin-bottom:8px;">Это подготовка к экзамену</div>
          <div style="font-size:14px; color:var(--subtext); line-height:1.5;">
            Лабораторной работы здесь нет.<br/>
            Уроки — на вкладке <strong>«Путь»</strong>, вопросы, карточки и пробный экзамен — на вкладке <strong>«Экзамен»</strong>.
          </div>
        </div>
      `;
      return;
    }

    const p = course.protocol;
    let protocolHtml = '';
    if (!p) {
      protocolHtml = `
        <div class="duo-card">
          Протокол не загружен. Нажмите «📷 Скан фото», чтобы распознать рукописный протокол.
        </div>`;
    } else {
      const metaChips = Object.entries(p.metadata || {})
        .map(([k, v]) => `<span class="meta-chip">${esc(k)}: ${esc(v)}</span>`)
        .join('');

      let tableHtml = '';
      if (p.headers && p.headers.length) {
        tableHtml = `
          <div style="font-size:12px; color:var(--subtext); margin-top:8px;">
            Нажмите на любую ячейку, чтобы отредактировать значение:
          </div>
          <div class="table-scroll">
            <table class="protocol-table">
              <thead><tr>${p.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
              <tbody>
                ${(p.rows || []).map((row, rIdx) => `
                  <tr>
                    ${p.headers.map((_, cIdx) => `<td data-row="${rIdx}" data-col="${cIdx}">${esc(row[cIdx] ?? '')}</td>`).join('')}
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <button id="add-protocol-row-btn" class="text-btn">＋ Добавить строку</button>
        `;
      }

      protocolHtml = `
        <div class="duo-card">
          <div style="font-weight:900; font-size:15.5px;">${esc(p.title)}</div>
          ${metaChips ? `<div class="chip-wrap">${metaChips}</div>` : ''}
          ${tableHtml}
          ${p.notes ? `<div style="margin-top:8px; padding-top:8px; border-top:1px solid var(--border); font-size:13px; font-weight:600;">${esc(p.notes)}</div>` : ''}
        </div>
      `;
    }

    const hasRemaining = (course.labSteps || []).some((s) => !s.isCompleted) || !(course.reportConclusion || '').trim();

    const stepsHtml = (course.labSteps || []).map((step) => {
      if (ui.expandedSteps[step.id] === undefined) {
        ui.expandedSteps[step.id] = !step.isCompleted && step.order === 1;
      }
      const isExpanded = !!ui.expandedSteps[step.id];
      const showHint = !!ui.shownStepHints[step.id];
      const isChecking = !!ui.checkingSteps[step.id];
      const isCode = step.stepType === 'code' || step.stepType === 'diagram';

      return `
        <div class="duo-card step-card" style="${step.isCompleted ? 'border-color:var(--duo-green);' : ''}">
          <div class="step-header" data-toggle-step="${esc(step.id)}">
            <div class="step-badge ${step.isCompleted ? 'done' : ''}">
              ${step.isCompleted ? '✓' : step.order}
            </div>
            <div style="flex:1; min-width:0;">
              <div style="font-weight:900; font-size:15.5px;">${esc(step.title)}</div>
              <div style="font-size:12px; font-weight:700; color:${step.isCompleted ? 'var(--duo-green-dark)' : 'var(--subtext)'};">
                ${step.isCompleted ? 'Выполнено ✓' : 'Нажмите, чтобы раскрыть шаг'}
              </div>
            </div>
            <span style="font-size:13px; color:var(--subtext);">${isExpanded ? '▲' : '▼'}</span>
          </div>
          ${isExpanded ? `
            <div class="step-body">
              <div style="font-size:14px; line-height:1.45;">${esc(step.description)}</div>
              ${step.formula ? `<div class="formula-box">${esc(step.formula)}</div>` : ''}
              ${step.expectedHint ? `
                <button class="text-btn" data-toggle-hint="${esc(step.id)}">
                  💡 ${showHint ? 'Скрыть ориентир' : 'Показать ориентир'}
                </button>
                ${showHint ? `<div class="hint-box">${esc(step.expectedHint)}</div>` : ''}
              ` : ''}
              <button class="duo-btn duo-btn-outlined duo-btn-sm" data-help-step="${esc(step.id)}" style="width:100%; margin:8px 0 12px; color:var(--duo-purple-dark);">
                🪄 Помочь выполнить по шагам
              </button>
              <textarea class="duo-textarea ${isCode ? 'mono' : ''}" rows="${isCode ? 7 : 4}"
                data-step-input="${esc(step.id)}"
                placeholder="${isCode ? 'Вставьте код, диаграмму или ключевые классы...' : 'Запишите расчёты, значения и выводы по этому шагу...'}">${esc(step.userAnswer || '')}</textarea>
              ${step.aiFeedback ? `
                <div class="feedback-box" style="background:${step.isCompleted ? 'rgba(88,204,2,0.13)' : 'rgba(255,150,0,0.14)'};">
                  <div style="font-weight:900; font-size:12.5px; margin-bottom:4px;">Комментарий ИИ-преподавателя:</div>
                  <div>${esc(step.aiFeedback)}</div>
                </div>
              ` : ''}
              <div class="btn-row" style="margin-top:12px;">
                <button class="duo-btn duo-btn-purple duo-btn-sm" data-ai-check="${esc(step.id)}" ${isChecking ? 'disabled' : ''}>
                  ${isChecking ? '⏳ Проверка...' : '✨ Проверить ИИ'}
                </button>
                <button class="duo-btn ${step.isCompleted ? 'duo-btn-gray' : ''} duo-btn-sm" data-done-step="${esc(step.id)}">
                  ${step.isCompleted ? '↩ Снять отметку' : '✓ Готово'}
                </button>
              </div>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    const reqsHtml = (course.reportRequirements || []).length ? `
      <div class="section-header">
        <h2 class="section-title">3. Чек-лист требований методички</h2>
      </div>
      <div class="duo-card" style="padding:8px 14px;">
        ${course.reportRequirements.map((req) => `
          <label class="checklist-item">
            <input type="checkbox" data-req-id="${esc(req.id)}" ${req.isChecked ? 'checked' : ''} />
            <div>
              <div class="checklist-title ${req.isChecked ? 'checked' : ''}">${esc(req.title)}</div>
              ${req.details ? `<div class="checklist-details">${esc(req.details)}</div>` : ''}
            </div>
          </label>
        `).join('')}
      </div>
    ` : '';

    container.innerHTML = `
      <div class="duo-card" style="border-color:${esc(course.colorHex)};">
        <div style="display:flex; align-items:center; gap:10px; margin-bottom:12px;">
          <span style="font-size:30px;">${esc(course.emoji)}</span>
          <div>
            <div style="font-size:11.5px; font-weight:900; color:${esc(course.colorHex)};">${esc(course.workType.toUpperCase())}</div>
            <div style="font-size:17px; font-weight:900;">${esc(course.title)}</div>
          </div>
        </div>
        <button id="open-report-btn" class="duo-btn duo-btn-blue" style="width:100%;">
          📄 Собрать и экспортировать отчёт
        </button>
      </div>

      <div class="section-header">
        <h2 class="section-title">1. Протокол и исходные данные</h2>
        <label class="text-btn" style="cursor:pointer;">
          ${ui.scanningProtocol ? '⏳ Распознаём...' : '📷 Скан фото'}
          <input id="scan-protocol-input" type="file" accept="image/*,application/pdf" style="display:none;" ${ui.scanningProtocol ? 'disabled' : ''} />
        </label>
      </div>
      ${protocolHtml}

      <div class="section-header">
        <h2 class="section-title">2. Пошаговое выполнение</h2>
        <span style="font-weight:900; color:var(--duo-green-dark);">${Store.completedLabStepsCount(course)}/${(course.labSteps || []).length}</span>
      </div>
      ${hasRemaining ? `
        <button id="help-all-lab-btn" class="duo-btn duo-btn-purple" style="width:100%; margin-bottom:12px;">
          🪄 Пройти всю лабу с помощником
        </button>
      ` : ''}
      ${stepsHtml}

      ${reqsHtml}
    `;

    document.getElementById('open-report-btn')?.addEventListener('click', () => openReportOverlay(course));

    document.getElementById('help-all-lab-btn')?.addEventListener('click', () => {
      const ids = (course.labSteps || []).filter((s) => !s.isCompleted).map((s) => s.id);
      if (!(course.reportConclusion || '').trim()) ids.push(null);
      if (ids.length) openLabHelperOverlay(course.id, ids);
    });

    container.querySelectorAll('[data-help-step]').forEach((btn) => {
      btn.addEventListener('click', () => openLabHelperOverlay(course.id, [btn.dataset.helpStep]));
    });

    document.getElementById('scan-protocol-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!Store.hasApiKey()) {
        showToast('Для распознавания протокола укажите API-ключ в настройках');
        openSettingsOverlay();
        return;
      }
      ui.scanningProtocol = true;
      renderLabTab(container);
      try {
        const att = await AI.readFileAsAttachment(file);
        const parsed = await AI.parseProtocolAttachment({
          settings: Store.getState().settings,
          attachment: att,
          courseContext: `${course.subject}: ${course.title}`,
        });
        Store.updateProtocol(course.id, parsed);
        showToast('Протокол распознан и обновлён! Проверьте таблицу.');
      } catch (err) {
        showToast('Ошибка распознавания: ' + err.message);
      } finally {
        ui.scanningProtocol = false;
        render();
      }
    });

    container.querySelectorAll('.protocol-table td').forEach((td) => {
      td.addEventListener('click', () => {
        const r = Number(td.dataset.row);
        const c = Number(td.dataset.col);
        const colName = course.protocol.headers[c];
        const curVal = course.protocol.rows[r]?.[c] ?? '';
        openCellEditModal(colName, curVal, (newVal) => {
          const newRows = course.protocol.rows.map((row) => [...row]);
          newRows[r][c] = newVal;
          Store.updateProtocol(course.id, { ...course.protocol, rows: newRows });
        });
      });
    });

    document.getElementById('add-protocol-row-btn')?.addEventListener('click', () => {
      const empty = course.protocol.headers.map((_, idx) => (idx === 0 ? String(course.protocol.rows.length + 1) : '—'));
      Store.updateProtocol(course.id, { ...course.protocol, rows: [...course.protocol.rows, empty] });
    });

    container.querySelectorAll('[data-toggle-step]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.toggleStep;
        ui.expandedSteps[id] = !ui.expandedSteps[id];
        renderLabTab(container);
      });
    });

    container.querySelectorAll('[data-toggle-hint]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.toggleHint;
        ui.shownStepHints[id] = !ui.shownStepHints[id];
        renderLabTab(container);
      });
    });

    container.querySelectorAll('[data-step-input]').forEach((ta) => {
      ta.addEventListener('input', () => {
        const step = course.labSteps.find((s) => s.id === ta.dataset.stepInput);
        if (step) {
          step.userAnswer = ta.value;
          localStorage.setItem('lablingo_courses_v1', JSON.stringify(Store.getState().courses));
        }
      });
    });

    container.querySelectorAll('[data-done-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.doneStep;
        const step = course.labSteps.find((s) => s.id === id);
        const ta = container.querySelector(`[data-step-input="${id}"]`);
        Store.updateLabStep(course.id, id, {
          userAnswer: ta ? ta.value : (step?.userAnswer || ''),
          isCompleted: !step.isCompleted,
        });
      });
    });

    container.querySelectorAll('[data-ai-check]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.aiCheck;
        const step = course.labSteps.find((s) => s.id === id);
        const ta = container.querySelector(`[data-step-input="${id}"]`);
        const answer = (ta ? ta.value : (step?.userAnswer || '')).trim();
        if (!answer) return showToast('Сначала введите решение или расчёт.');
        if (!Store.hasApiKey()) {
          showToast('Для проверки ИИ укажите API-ключ в настройках');
          return openSettingsOverlay();
        }
        ui.checkingSteps[id] = true;
        renderLabTab(container);
        try {
          const res = await AI.evaluateLabStep({
            settings: Store.getState().settings,
            course,
            step,
            studentAnswer: answer,
          });
          Store.updateLabStep(course.id, id, {
            userAnswer: answer,
            isCompleted: res.passed,
            aiFeedback: res.feedback,
          });
          showToast(res.passed ? 'Шаг зачтён! +30 XP 🎉' : 'Есть замечания — посмотрите комментарий ИИ.');
        } catch (err) {
          showToast('Ошибка проверки: ' + err.message);
        } finally {
          ui.checkingSteps[id] = false;
          render();
        }
      });
    });

    container.querySelectorAll('[data-req-id]').forEach((cb) => {
      cb.addEventListener('change', () => Store.toggleReportRequirement(course.id, cb.dataset.reqId));
    });
  }

  // ===== TAB 3: Defense / Exam & AI Tutor =====
  function renderDefenseTab(container) {
    const course = Store.getActiveCourse();
    if (!course) {
      container.innerHTML = `<div class="duo-card">Нет активного курса.</div>`;
      return;
    }

    const isExam = Store.isExam(course);
    const segHtml = `
      <div class="segmented">
        <button class="seg-btn ${ui.defenseSubTab === 0 ? 'active' : ''}" data-dtab="0">🎓 ${isExam ? 'Экзамен' : 'Защита лабы'}</button>
        <button class="seg-btn ${ui.defenseSubTab === 1 ? 'active' : ''}" data-dtab="1">💬 ИИ-Репетитор</button>
      </div>
    `;

    if (ui.defenseSubTab === 0) {
      const qs = course.defenseQuestions || [];
      if (!qs.length) {
        container.innerHTML = segHtml + `<div class="duo-card">Контрольные вопросы для этого курса не добавлены.</div>`;
        bindDefenseSubTabs(container);
        return;
      }

      const passedCount = qs.filter((q) => Study.isLearned(q)).length;
      const now = new Date();
      const plan = Study.todayPlan(qs, course.examDate || '', now);
      const planIds = new Set(plan.map((q) => q.id));
      const daysLeft = Study.daysUntil(course.examDate || '', now);

      let examDateTitle = 'Укажите дату экзамена';
      if (daysLeft !== null) {
        if (daysLeft < 0) examDateTitle = 'Дата экзамена прошла';
        else if (daysLeft === 0) examDateTitle = 'Экзамен сегодня!';
        else examDateTitle = `До экзамена дней: ${daysLeft}`;
      }

      let ordered = [...qs];
      if (Array.isArray(ui.shuffledOrder)) {
        ordered.sort((a, b) => ui.shuffledOrder.indexOf(a.id) - ui.shuffledOrder.indexOf(b.id));
      }
      const visible = ordered
        .filter((q) => !ui.onlyUnlearned || !Study.isLearned(q))
        .filter((q) => !ui.onlyToday || planIds.has(q.id));

      const cardsHtml = visible.map((q) => {
        const number = qs.indexOf(q) + 1;
        const isRev = !!ui.revealedDefense[q.id];
        const isGrad = !!ui.gradingDefense[q.id];
        const score = q.lastScore;
        return `
          <div class="duo-card" style="margin-bottom:12px; ${score !== null && score >= 70 ? 'border-color:var(--duo-green);' : ''}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
              <span class="topic-pill">Вопрос ${number} • ${esc(q.topic)}</span>
              ${score !== null && score !== undefined ? `<span class="score-pill ${score >= 70 ? 'good' : 'mid'}">${score}/100</span>` : ''}
            </div>
            <div style="font-weight:900; font-size:15.5px; margin-bottom:10px;">${esc(q.question)}</div>
            <textarea class="duo-textarea" rows="3" data-def-input="${esc(q.id)}" placeholder="Напишите ваш ответ своими словами...">${esc(q.userAnswer || '')}</textarea>
            <button type="button" class="mic-btn" data-mic-for="${esc(q.id)}">🎙️ Продиктовать</button>
            <div class="btn-row" style="margin-top:8px;">
              <button class="duo-btn duo-btn-purple duo-btn-sm" data-grade-def="${esc(q.id)}" ${isGrad ? 'disabled' : ''}>
                ${isGrad ? '⏳ Оценка...' : '✨ Оценка ИИ'}
              </button>
              <button class="duo-btn duo-btn-outlined duo-btn-sm" data-reveal-def="${esc(q.id)}">
                ${isRev ? 'Скрыть ответ' : 'Эталон'}
              </button>
            </div>
            ${q.aiFeedback ? `<div class="feedback-box" style="background:rgba(28,176,246,0.1);">${esc(q.aiFeedback)}</div>` : ''}
            ${isRev ? `
              <div class="feedback-box" style="background:rgba(88,204,2,0.12);">
                <div style="font-weight:900; font-size:12.5px; color:var(--duo-green-dark); margin-bottom:4px;">Эталонный ответ:</div>
                <div style="font-weight:700; white-space:pre-wrap;">${esc(q.modelAnswer)}</div>
                <div style="text-align:right; margin-top:6px;">
                  <button class="text-btn" data-self-pass="${esc(q.id)}">✓ Знаю этот вопрос (+20 XP)</button>
                </div>
              </div>
            ` : ''}
          </div>
        `;
      }).join('');

      container.innerHTML = `
        ${segHtml}
        <div class="duo-card" style="border-color:var(--duo-purple); display:flex; align-items:center; gap:12px; margin-bottom:12px;">
          <span style="font-size:32px;">🛡️</span>
          <div>
            <div style="font-weight:900; font-size:16px;">${isExam ? 'Готовность к экзамену' : 'Готовность к защите'}</div>
            <div style="font-weight:700; color:var(--duo-purple-dark);">Освоено вопросов: ${passedCount} из ${qs.length}</div>
          </div>
        </div>

        <div class="duo-card" style="margin-bottom:12px; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:10px;">
            <span style="font-size:24px;">📅</span>
            <div>
              <div style="font-weight:900; font-size:14.5px;">${esc(examDateTitle)}</div>
              <div style="font-size:13px; font-weight:700; color:var(--subtext);">На сегодня вопросов: ${plan.length}</div>
            </div>
          </div>
          <input id="exam-date-input" class="duo-input" type="date" value="${esc(course.examDate || '')}" style="width:auto; padding:7px 10px; font-size:13px;" />
        </div>

        <div class="btn-row" style="margin-bottom:8px;">
          <button id="open-mock-exam-btn" class="duo-btn duo-btn-purple duo-btn-sm">⏱️ Пробный экзамен</button>
          <button id="open-cards-btn" class="duo-btn duo-btn-blue duo-btn-sm">🃏 Карточки</button>
        </div>

        <div style="text-align:center; margin-bottom:8px;">
          <button id="export-cheatsheet-btn" class="text-btn">📄 Шпаргалка в PDF</button>
        </div>

        <div class="chip-wrap" style="margin-bottom:14px;">
          <button id="filter-today-btn" class="preset-chip ${ui.onlyToday ? 'active' : ''}">На сегодня (${plan.length})</button>
          <button id="filter-unlearned-btn" class="preset-chip ${ui.onlyUnlearned ? 'active' : ''}">Только невыученные</button>
          <button id="shuffle-def-btn" class="preset-chip">🔀 Перемешать</button>
        </div>

        ${visible.length ? cardsHtml : `<div class="duo-card" style="text-align:center; color:var(--subtext); font-weight:800;">По выбранному фильтру вопросов нет 🎉</div>`}
      `;

      document.getElementById('exam-date-input')?.addEventListener('change', (e) => {
        Store.setExamDate(course.id, e.target.value);
      });
      document.getElementById('open-mock-exam-btn')?.addEventListener('click', () => openMockExamOverlay(course.id));
      document.getElementById('open-cards-btn')?.addEventListener('click', () => openCardsOverlay(course.id));
      document.getElementById('export-cheatsheet-btn')?.addEventListener('click', () => Report.exportCheatSheet(course));

      document.getElementById('filter-today-btn')?.addEventListener('click', () => {
        ui.onlyToday = !ui.onlyToday;
        renderDefenseTab(container);
      });
      document.getElementById('filter-unlearned-btn')?.addEventListener('click', () => {
        ui.onlyUnlearned = !ui.onlyUnlearned;
        renderDefenseTab(container);
      });
      document.getElementById('shuffle-def-btn')?.addEventListener('click', () => {
        ui.shuffledOrder = qs.map((q) => q.id).sort(() => Math.random() - 0.5);
        renderDefenseTab(container);
      });

      container.querySelectorAll('[data-def-input]').forEach((ta) => {
        const q = qs.find((x) => x.id === ta.dataset.defInput);
        const saveDraft = (val) => {
          if (q) {
            q.userAnswer = val;
            localStorage.setItem('lablingo_courses_v1', JSON.stringify(Store.getState().courses));
          }
        };
        ta.addEventListener('input', () => saveDraft(ta.value));
        const micBtn = container.querySelector(`[data-mic-for="${ta.dataset.defInput}"]`);
        bindVoiceButton(micBtn, ta, saveDraft);
      });

      container.querySelectorAll('[data-reveal-def]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.revealDef;
          ui.revealedDefense[id] = !ui.revealedDefense[id];
          renderDefenseTab(container);
        });
      });

      container.querySelectorAll('[data-self-pass]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.selfPass;
          const ta = container.querySelector(`[data-def-input="${id}"]`);
          Store.updateDefenseQuestion(course.id, id, {
            userAnswer: ta ? ta.value : '',
            lastScore: 100,
            aiFeedback: 'Самопроверка: знаю ответ! (+20 XP)',
          });
          showToast('Отлично! +20 XP 🎉');
        });
      });

      container.querySelectorAll('[data-grade-def]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.gradeDef;
          const q = qs.find((x) => x.id === id);
          const ta = container.querySelector(`[data-def-input="${id}"]`);
          const answer = (ta ? ta.value : (q?.userAnswer || '')).trim();
          if (!answer) return showToast('Сначала напишите свой ответ.');
          if (!Store.hasApiKey()) {
            const score = Study.keywordScore(answer, q.modelAnswer);
            Store.updateDefenseQuestion(course.id, id, {
              userAnswer: answer,
              lastScore: score,
              aiFeedback: 'Офлайн-проверка по ключевым терминам (укажите API-ключ для полноценной проверки ИИ). Нажмите «Эталон» для сверки.',
            });
            return;
          }
          ui.gradingDefense[id] = true;
          renderDefenseTab(container);
          try {
            const res = await AI.evaluateDefenseAnswer({
              settings: Store.getState().settings,
              course,
              question: q,
              studentAnswer: answer,
            });
            Store.updateDefenseQuestion(course.id, id, {
              userAnswer: answer,
              lastScore: res.score,
              aiFeedback: res.feedback,
            });
          } catch (err) {
            showToast('Ошибка проверки: ' + err.message);
          } finally {
            ui.gradingDefense[id] = false;
            render();
          }
        });
      });
    } else {
      // AI Tutor Chat
      const messages = Store.getChat(course.id);
      let chatHtml = '';
      if (!messages.length) {
        chatHtml = `
          <div class="duo-card" style="border-color:var(--duo-purple);">
            <div style="font-weight:900; font-size:16.5px; margin-bottom:6px;">ИИ-репетитор по вашему курсу</div>
            <div style="font-size:14px; margin-bottom:12px;">
              Я знаю контекст «${esc(course.title)}». Спросите про формулы, теорию, код или подготовку к защите/экзамену!
            </div>
            <div class="chip-wrap">
              <button class="quick-chip" data-qprompt="Объясни главные формулы и понятия из этой темы простыми словами.">Объясни главное простыми словами</button>
              <button class="quick-chip" data-qprompt="Посмотри мои материалы и подскажи порядок подготовки по шагам.">Подскажи порядок подготовки</button>
              <button class="quick-chip" data-qprompt="Задай мне один каверзный вопрос преподавателя на защиту или экзамен.">Задай каверзный вопрос</button>
            </div>
          </div>
        `;
      } else {
        chatHtml = `
          <div id="chat-messages" class="chat-messages">
            ${messages.map((m) => `
              <div class="chat-bubble ${m.isUser ? 'user' : 'ai'}">
                ${m.isUser ? esc(m.text) : MD.render(m.text)}
              </div>
            `).join('')}
          </div>
        `;
      }

      container.innerHTML = `
        ${segHtml}
        <div class="chat-container">
          ${chatHtml}
          <div class="chat-input-bar">
            <textarea id="chat-input" class="duo-input" rows="2" placeholder="Задайте вопрос репетитору..." style="min-height:48px; resize:none;"></textarea>
            <button id="chat-send-btn" class="duo-btn" style="height:48px; padding:0 16px;" ${ui.sendingChat ? 'disabled' : ''}>
              ${ui.sendingChat ? '⏳' : '➤'}
            </button>
          </div>
        </div>
      `;

      const msgBox = document.getElementById('chat-messages');
      if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;

      async function sendChat(rawText) {
        const text = String(rawText || '').trim();
        if (!text) return;
        Store.appendChat(course.id, { id: 'u_' + Date.now(), isUser: true, text });
        if (!Store.hasApiKey()) {
          Store.appendChat(course.id, {
            id: 'a_' + Date.now(),
            isUser: false,
            text: 'Чтобы ИИ-репетитор отвечал на вопросы, добавьте API-ключ на вкладке **Курсы → Настройки API**.',
          });
          return;
        }
        ui.sendingChat = true;
        renderDefenseTab(container);
        try {
          const reply = await AI.askTutor({
            settings: Store.getState().settings,
            course,
            history: Store.getChat(course.id),
            question: text,
          });
          Store.appendChat(course.id, { id: 'a_' + Date.now(), isUser: false, text: reply });
        } catch (err) {
          Store.appendChat(course.id, { id: 'e_' + Date.now(), isUser: false, text: 'Не удалось получить ответ: ' + err.message });
        } finally {
          ui.sendingChat = false;
          render();
        }
      }

      document.getElementById('chat-send-btn')?.addEventListener('click', () => sendChat(document.getElementById('chat-input').value));
      document.getElementById('chat-input')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(e.target.value); }
      });
      container.querySelectorAll('[data-qprompt]').forEach((chip) => {
        chip.addEventListener('click', () => sendChat(chip.dataset.qprompt));
      });
    }

    bindDefenseSubTabs(container);
  }

  function bindDefenseSubTabs(container) {
    container.querySelectorAll('[data-dtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.defenseSubTab = Number(btn.dataset.dtab);
        renderDefenseTab(container);
      });
    });
  }

  // ===== TAB 4: Library, Exam Prep & Backup/Restore (Курсы) =====
  function renderLibraryTab(container) {
    const { settings, courses, activeCourseId } = Store.getState();
    const hasKey = Store.hasApiKey();

    const coursesHtml = courses.map((c) => {
      const isSelected = c.id === activeCourseId;
      const done = Store.completedLessonsCount(c);
      const total = Store.totalLessons(c);
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;

      return `
        <div class="duo-card clickable" data-select-course="${esc(c.id)}" style="margin-bottom:12px; ${isSelected ? `border-color:${esc(c.colorHex)};` : ''}">
          <div style="display:flex; align-items:center; gap:12px; margin-bottom:10px;">
            <span style="font-size:30px;">${esc(c.emoji)}</span>
            <div style="flex:1; min-width:0;">
              <div style="display:flex; align-items:center; gap:6px;">
                <span style="font-weight:900; font-size:12.5px; color:${esc(c.colorHex)};">${esc(c.subject)}</span>
                ${c.isDemo ? `<span style="background:rgba(255,200,0,0.22); color:var(--duo-gold-dark); font-size:10px; font-weight:900; padding:1px 6px; border-radius:6px;">ГУАП</span>` : ''}
                ${Store.isExam(c) ? `<span style="background:rgba(255,150,0,0.2); color:var(--duo-orange-dark); font-size:10px; font-weight:900; padding:1px 6px; border-radius:6px;">ЭКЗАМЕН</span>` : ''}
              </div>
              <div style="font-weight:900; font-size:16px;">${esc(c.title)}</div>
            </div>
            ${!c.isDemo ? `<button class="icon-btn" data-delete-course="${esc(c.id)}" title="Удалить курс">🗑️</button>` : ''}
          </div>
          <div class="progress-track" style="height:8px;">
            <div class="progress-fill" style="width:${pct}%; background:${esc(c.colorHex)};"></div>
          </div>
          <div style="display:flex; justify-content:space-between; margin-top:6px; font-size:12px; font-weight:700; color:var(--subtext);">
            <span>Уроки: ${done}/${total}</span>
            <span>${Store.isExam(c)
              ? `Вопросы: ${(c.defenseQuestions || []).filter(Study.isLearned).length}/${(c.defenseQuestions || []).length}`
              : `Шаги лабы: ${Store.completedLabStepsCount(c)}/${(c.labSteps || []).length}`}</span>
          </div>
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <div id="api-status-card" class="duo-card clickable" style="border-color:${hasKey ? 'var(--duo-green)' : 'var(--duo-orange)'}; display:flex; align-items:center; gap:12px; margin-bottom:16px;">
        <div style="width:44px; height:44px; border-radius:14px; display:flex; align-items:center; justify-content:center; font-size:22px; background:${hasKey ? 'rgba(88,204,2,0.16)' : 'rgba(255,150,0,0.16)'};">
          ${hasKey ? '🔑' : '⚠️'}
        </div>
        <div style="flex:1; min-width:0;">
          <div style="font-weight:900; font-size:15px;">
            ${hasKey ? `ИИ подключён (${esc(settings.model)})` : 'Настройте API-ключ нейросети'}
          </div>
          <div style="font-size:12.5px; color:var(--subtext);">
            ${hasKey ? `Студент: ${esc(settings.studentName)}, гр. ${esc(settings.studentGroup)}` : 'Gemini API или OpenAI / OpenRouter / DeepSeek'}
          </div>
        </div>
        <span style="font-size:20px;">⚙️</span>
      </div>

      <button id="lib-import-btn" class="duo-btn" style="width:100%; margin-bottom:10px;">
        📤 Загрузить методичку и протокол
      </button>
      <button id="lib-exam-btn" class="duo-btn duo-btn-orange" style="width:100%; margin-bottom:8px;">
        🎓 Подготовиться к экзамену
      </button>

      <div style="display:flex; justify-content:center; gap:12px; margin-bottom:6px; flex-wrap:wrap;">
        <button id="backup-export-btn" class="text-btn">⬆️ Сохранить копию</button>
        <label class="text-btn" style="cursor:pointer;">
          ⬇️ Восстановить
          <input id="backup-import-input" type="file" accept=".json,application/json" style="display:none;" />
        </label>
      </div>

      <div class="section-header">
        <h2 class="section-title">Ваши предметы и работы</h2>
      </div>
      ${coursesHtml}
    `;

    document.getElementById('api-status-card')?.addEventListener('click', openSettingsOverlay);
    document.getElementById('lib-import-btn')?.addEventListener('click', openImportOverlay);
    document.getElementById('lib-exam-btn')?.addEventListener('click', openExamPrepOverlay);
    document.getElementById('backup-export-btn')?.addEventListener('click', () => {
      Store.exportBackup();
      showToast('Резервная копия скачана ✓');
    });
    document.getElementById('backup-import-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!confirm('Курсы, которые есть в копии, заменят ваши текущие вместе с прогрессом по ним. Восстановить?')) return;
      try {
        const text = await file.text();
        const count = Store.restoreBackup(text);
        showToast(`Восстановлено курсов: ${count} ✓`);
      } catch (err) {
        showToast('Не удалось восстановить: ' + err.message);
      }
    });

    container.querySelectorAll('[data-select-course]').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-delete-course]')) return;
        ui.shuffledOrder = null;
        Store.selectCourse(card.dataset.selectCourse);
        setTab('learn');
      });
    });

    container.querySelectorAll('[data-delete-course]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm('Удалить этот курс?')) {
          Store.deleteCourse(btn.dataset.deleteCourse);
          showToast('Курс удалён');
        }
      });
    });
  }

  // ===== OVERLAY: Guided AI Lab Helper =====
  function openLabHelperOverlay(courseId, stepIds) {
    const root = document.getElementById('overlay-root');
    const st = { itemIdx: 0, stageIdx: 0, picked: null, guide: null, error: null, resultText: '', reqNum: 0 };

    function getCourse() { return Store.getState().courses.find((c) => c.id === courseId); }
    function getStep() {
      const id = stepIds[st.itemIdx];
      return id ? (getCourse()?.labSteps || []).find((s) => s.id === id) : null;
    }

    function close() {
      root.classList.add('hidden');
      root.innerHTML = '';
      render();
    }

    async function load() {
      const req = ++st.reqNum;
      st.guide = null;
      st.error = null;
      st.stageIdx = 0;
      st.picked = null;
      renderHelper();

      const step = getStep();
      const course = getCourse();
      if (!Store.hasApiKey()) {
        st.guide = AI.offlineLabGuide(step);
        st.resultText = st.guide.result;
        st.error = 'Без API-ключа помощник не может решить пункт. Вот черновик с пропусками.';
        return renderHelper();
      }
      try {
        const guide = await AI.buildLabGuide({ settings: Store.getState().settings, course, step });
        if (req !== st.reqNum) return;
        st.guide = guide;
        st.resultText = guide.result;
        renderHelper();
      } catch (err) {
        if (req !== st.reqNum) return;
        st.guide = AI.offlineLabGuide(step);
        st.resultText = st.guide.result;
        st.error = `ИИ не ответил: ${err.message}\nМожно повторить или заполнить черновик вручную.`;
        renderHelper();
      }
    }

    function nextItem() {
      if (st.itemIdx + 1 >= stepIds.length) return close();
      st.itemIdx++;
      load();
    }

    function renderHelper() {
      const step = getStep();
      const course = getCourse();
      const title = step ? `Пункт ${step.order}` : 'Выводы';
      const headerTitle = stepIds.length > 1 ? `${title} · ${st.itemIdx + 1} из ${stepIds.length}` : title;

      if (!st.guide) {
        root.innerHTML = `
          <div class="overlay-header"><div class="overlay-header-inner">
            <button id="close-helper-btn" class="icon-btn">←</button>
            <h1 class="overlay-title">${esc(headerTitle)}</h1>
          </div></div>
          <div class="overlay-body" style="display:flex; align-items:center; justify-content:center; text-align:center;">
            <div>
              <div style="font-size:38px; margin-bottom:10px;">🪄</div>
              <div style="font-weight:900; font-size:16px;">Помощник разбирает пункт...</div>
            </div>
          </div>`;
        document.getElementById('close-helper-btn').addEventListener('click', close);
        return;
      }

      const total = st.guide.stages.length;
      const atResult = st.stageIdx >= total;
      let bodyHtml = step ? `<div style="font-size:19px; font-weight:900; margin-bottom:12px;">${esc(step.title)}</div>` : '';

      if (!atResult) {
        const stage = st.guide.stages[st.stageIdx];
        const hasQ = stage.question && stage.options.length >= 2 && stage.correctIndex >= 0 && stage.correctIndex < stage.options.length;
        const answered = st.picked !== null || !hasQ;
        const pct = Math.round((st.stageIdx / total) * 100);

        bodyHtml += `
          <div class="progress-track" style="margin-bottom:14px;"><div class="progress-fill" style="width:${pct}%;"></div></div>
          ${stage.explain ? `<div class="duo-card" style="margin-bottom:14px;">${MD.render(stage.explain)}</div>` : ''}
          ${hasQ ? `
            <div style="font-size:17px; font-weight:900; margin-bottom:10px;">${esc(stage.question)}</div>
            ${stage.options.map((opt, i) => {
              let style = '';
              if (answered) {
                if (i === stage.correctIndex) style = 'border-color:var(--duo-green); background:rgba(88,204,2,0.12);';
                else if (i === st.picked) style = 'border-color:var(--duo-red); background:rgba(255,75,75,0.12);';
              }
              return `<div class="duo-card clickable" data-helper-opt="${i}" style="margin-bottom:10px; ${style}">${esc(opt)}</div>`;
            }).join('')}
            ${!answered ? `<button id="helper-dontknow-btn" class="text-btn">Не знаю, покажи</button>` : ''}
          ` : ''}
          ${answered ? `
            ${stage.why ? `<div style="margin:10px 0; font-weight:700;">${esc(stage.why)}</div>` : ''}
            ${stage.fragment ? `
              <div class="duo-card" style="border-color:var(--duo-green); margin:12px 0;">
                <div style="font-weight:900; margin-bottom:6px;">В отчёт пойдёт:</div>
                ${MD.render(stage.fragment)}
              </div>
            ` : ''}
            <button id="helper-next-stage-btn" class="duo-btn" style="width:100%; margin-top:10px;">Дальше</button>
          ` : ''}
          <div style="text-align:center; margin-top:10px;">
            <button id="helper-skip-stages-btn" class="text-btn">Сразу показать готовый ответ</button>
          </div>
        `;
      } else {
        const old = step ? step.userAnswer : course.reportConclusion;
        bodyHtml += `
          ${st.error ? `
            <div class="duo-card" style="border-color:var(--duo-orange); margin-bottom:10px; white-space:pre-wrap;">${esc(st.error)}</div>
            ${Store.hasApiKey() ? `<button id="helper-retry-btn" class="text-btn" style="margin-bottom:10px;">🔄 Повторить</button>` : ''}
          ` : ''}
          <div style="font-weight:800; margin-bottom:6px;">Проверь числа и факты, поправь под себя и впиши.</div>
          ${(old || '').trim() ? `<div style="color:var(--duo-orange-dark); font-size:13px; font-weight:800; margin-bottom:8px;">Прежний текст этого пункта будет заменён.</div>` : ''}
          <textarea id="helper-result-input" class="duo-textarea" rows="9">${esc(st.resultText)}</textarea>
          <button id="helper-save-btn" class="duo-btn" style="width:100%; margin-top:14px;">✓ Вписать в отчёт</button>
          <div style="text-align:center; margin-top:8px;">
            <button id="helper-skip-item-btn" class="text-btn">Пропустить пункт</button>
          </div>
        `;
      }

      root.innerHTML = `
        <div class="overlay-header"><div class="overlay-header-inner">
          <button id="close-helper-btn" class="icon-btn">←</button>
          <h1 class="overlay-title">${esc(headerTitle)}</h1>
        </div></div>
        <div class="overlay-body"><div class="overlay-body-inner">${bodyHtml}</div></div>
      `;

      document.getElementById('close-helper-btn').addEventListener('click', close);
      root.querySelectorAll('[data-helper-opt]').forEach((el) => {
        el.addEventListener('click', () => {
          if (st.picked !== null) return;
          st.picked = Number(el.dataset.helperOpt);
          renderHelper();
        });
      });
      document.getElementById('helper-dontknow-btn')?.addEventListener('click', () => { st.picked = -1; renderHelper(); });
      document.getElementById('helper-next-stage-btn')?.addEventListener('click', () => { st.stageIdx++; st.picked = null; renderHelper(); });
      document.getElementById('helper-skip-stages-btn')?.addEventListener('click', () => { st.stageIdx = total; renderHelper(); });
      document.getElementById('helper-retry-btn')?.addEventListener('click', load);
      document.getElementById('helper-result-input')?.addEventListener('input', (e) => { st.resultText = e.target.value; });
      document.getElementById('helper-skip-item-btn')?.addEventListener('click', nextItem);
      document.getElementById('helper-save-btn')?.addEventListener('click', () => {
        const text = st.resultText.trim();
        if (!text) return;
        const complete = !text.toLowerCase().includes('[впиши');
        if (!step) {
          Store.updateReportConclusion(courseId, text);
        } else {
          Store.updateLabStep(courseId, step.id, { userAnswer: text, isCompleted: complete });
        }
        showToast(complete ? 'Вписано в отчёт ✓' : 'Сохранён черновик: заполни места [впиши: …]');
        nextItem();
      });
    }

    root.classList.remove('hidden');
    load();
  }

  // ===== OVERLAY: Flashcards (Карточки) =====
  function openCardsOverlay(courseId) {
    const root = document.getElementById('overlay-root');
    const course = Store.getState().courses.find((c) => c.id === courseId);
    const qs = course?.defenseQuestions || [];
    if (!qs.length) return showToast('Нет вопросов для карточек.');

    let idx = 0;
    let flipped = false;

    function close() {
      root.classList.add('hidden');
      root.innerHTML = '';
      render();
    }

    function mark(known) {
      const q = qs[idx];
      Store.updateDefenseQuestion(courseId, q.id, {
        userAnswer: q.userAnswer || '',
        lastScore: known ? 100 : 0,
        aiFeedback: 'Самопроверка по карточке',
      });
      if (idx + 1 < qs.length) {
        idx++;
        flipped = false;
        renderCard();
      } else {
        showToast('Все карточки пройдены! 🎉');
        close();
      }
    }

    function renderCard() {
      const q = qs[idx];
      root.innerHTML = `
        <div class="overlay-header"><div class="overlay-header-inner">
          <button id="close-cards-btn" class="icon-btn">←</button>
          <h1 class="overlay-title">Карточки (${idx + 1} из ${qs.length})</h1>
        </div></div>
        <div class="overlay-body"><div class="overlay-body-inner">
          <div id="flashcard-box" class="duo-card flashcard-stage" style="${flipped ? 'border-color:var(--duo-green);' : ''}">
            <div class="topic-pill" style="margin-bottom:14px;">${flipped ? 'ЭТАЛОННЫЙ ОТВЕТ' : esc(q.topic)}</div>
            <div style="font-size:${flipped ? '16px' : '21px'}; font-weight:${flipped ? '700' : '900'}; line-height:1.45; white-space:pre-wrap;">
              ${esc(flipped ? q.modelAnswer : q.question)}
            </div>
          </div>
          <div style="text-align:center; color:var(--subtext); font-size:13px; font-weight:700; margin:12px 0;">
            Нажмите на карточку, чтобы перевернуть.
          </div>
          <div class="btn-row" style="margin-bottom:12px;">
            <button id="card-again-btn" class="duo-btn duo-btn-outlined" style="color:var(--duo-orange-dark);">Повторить</button>
            <button id="card-know-btn" class="duo-btn">Знаю ✓</button>
          </div>
          <div style="display:flex; justify-content:space-between;">
            <button id="card-prev-btn" class="text-btn" ${idx === 0 ? 'disabled' : ''}>← Назад</button>
            <button id="card-next-btn" class="text-btn" ${idx >= qs.length - 1 ? 'disabled' : ''}>Вперёд →</button>
          </div>
        </div></div>
      `;

      document.getElementById('close-cards-btn').addEventListener('click', close);
      document.getElementById('flashcard-box').addEventListener('click', () => { flipped = !flipped; renderCard(); });
      document.getElementById('card-again-btn').addEventListener('click', () => mark(false));
      document.getElementById('card-know-btn').addEventListener('click', () => mark(true));
      document.getElementById('card-prev-btn').addEventListener('click', () => { if (idx > 0) { idx--; flipped = false; renderCard(); } });
      document.getElementById('card-next-btn').addEventListener('click', () => { if (idx < qs.length - 1) { idx++; flipped = false; renderCard(); } });
    }

    root.classList.remove('hidden');
    renderCard();
  }

  // ===== OVERLAY: Mock Exam (Пробный экзамен) =====
  function openMockExamOverlay(courseId) {
    const root = document.getElementById('overlay-root');
    const course = Store.getState().courses.find((c) => c.id === courseId);
    const pool = [...(course?.defenseQuestions || [])].sort(() => Math.random() - 0.5);
    if (!pool.length) return showToast('Нет вопросов для билета.');

    const tasks = pool.slice(0, 3).map((q) => ({ question: q, followUp: false, answer: '', score: null, feedback: '' }));
    let endTime = Date.now() + 20 * 60 * 1000;
    let checking = false;
    let done = false;

    function timeLeftSec() { return Math.max(0, Math.floor((endTime - Date.now()) / 1000)); }
    function formatTimer() {
      const s = timeLeftSec();
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }

    const interval = setInterval(() => {
      const el = document.getElementById('mock-timer-title');
      if (el && !done) el.textContent = `Билет • ${formatTimer()}`;
      if (timeLeftSec() === 0 && !done) renderMock();
    }, 1000);

    function close() {
      clearInterval(interval);
      root.classList.add('hidden');
      root.innerHTML = '';
      render();
    }

    async function gradeTask(task) {
      const ans = task.answer.trim();
      const q = task.question;
      if (!ans) {
        task.score = 0;
        task.feedback = 'Нет ответа.';
      } else if (!Store.hasApiKey()) {
        task.score = Study.keywordScore(ans, q.modelAnswer);
        task.feedback = 'Офлайн-проверка по ключевым словам.';
      } else {
        const res = await AI.evaluateDefenseAnswer({
          settings: Store.getState().settings,
          course,
          question: q,
          studentAnswer: ans,
        });
        task.score = res.score;
        task.feedback = res.feedback;
      }
      if (!task.followUp && ans) {
        Store.updateDefenseQuestion(courseId, q.id, {
          userAnswer: ans,
          lastScore: task.score,
          aiFeedback: task.feedback,
        });
      }
    }

    async function submit() {
      checking = true;
      renderMock();
      try {
        for (const t of [...tasks]) {
          if (t.score !== null) continue;
          if (t.followUp && timeLeftSec() === 0 && !t.answer.trim()) {
            const idx = tasks.indexOf(t);
            if (idx !== -1) tasks.splice(idx, 1);
            continue;
          }
          await gradeTask(t);
        }
        const alreadyAsked = tasks.some((t) => t.followUp);
        if (!alreadyAsked && Store.hasApiKey() && timeLeftSec() > 0) {
          const answered = tasks.filter((t) => t.answer.trim());
          if (answered.length) {
            answered.sort((a, b) => a.score - b.score);
            const weakest = answered[0];
            const map = await AI.completeJson({
              settings: Store.getState().settings,
              systemPrompt: 'Ты экзаменатор. Задай один короткий дополнительный вопрос по ответу студента, чтобы проверить понимание. Верни СТРОГО JSON: {"question": "...", "modelAnswer": "..."}',
              userPrompt: `Вопрос: ${weakest.question.question}\nЭталон: ${weakest.question.modelAnswer}\nОтвет студента: ${weakest.answer}`,
            });
            const qText = String(map.question || '').trim();
            if (qText) {
              tasks.push({
                question: { id: 'follow', topic: weakest.question.topic, question: qText, modelAnswer: map.modelAnswer || '' },
                followUp: true, answer: '', score: null, feedback: '',
              });
              const minEnd = Date.now() + 5 * 60 * 1000;
              if (endTime < minEnd) endTime = minEnd;
              checking = false;
              showToast('Экзаменатор задал дополнительный вопрос!');
              return renderMock();
            }
          }
        }
        clearInterval(interval);
        done = true;
      } catch (err) {
        showToast('Ошибка проверки: ' + err.message);
      } finally {
        checking = false;
        renderMock();
      }
    }

    function renderMock() {
      const left = timeLeftSec();
      const total = tasks.reduce((sum, t) => sum + (t.score ?? 0), 0);
      const avg = tasks.length ? Math.round(total / tasks.length) : 0;

      root.innerHTML = `
        <div class="overlay-header"><div class="overlay-header-inner">
          <button id="close-mock-btn" class="icon-btn">←</button>
          <h1 id="mock-timer-title" class="overlay-title">${done ? 'Результат' : `Билет • ${formatTimer()}`}</h1>
        </div></div>
        <div class="overlay-body"><div class="overlay-body-inner">
          ${done ? `
            <div class="duo-card" style="border-color:${avg >= Study.passScore ? 'var(--duo-green)' : 'var(--duo-orange)'}; margin-bottom:14px;">
              <div style="font-size:19px; font-weight:900;">Средний балл: ${avg} из 100</div>
              <div style="font-weight:800; margin-top:4px;">${avg >= Study.passScore ? 'Экзамен сдан 🎉' : 'Пока не сдан, повторите слабые вопросы.'}</div>
            </div>
          ` : (left === 0 ? `<div class="duo-card" style="border-color:var(--duo-orange); margin-bottom:12px;">Время вышло, отправьте то, что успели.</div>` : '')}

          ${tasks.map((t, idx) => {
            const locked = t.score !== null || left === 0;
            return `
              <div class="duo-card" style="margin-bottom:12px;">
                <div style="font-weight:900; font-size:15.5px; margin-bottom:10px;">
                  ${t.followUp ? 'Дополнительный вопрос' : `Вопрос ${idx + 1}`}: ${esc(t.question.question)}
                </div>
                <textarea class="duo-textarea" rows="4" data-mock-input="${idx}" ${locked ? 'readonly' : ''} placeholder="Ваш ответ...">${esc(t.answer)}</textarea>
                ${!locked ? `<button type="button" class="mic-btn" data-mock-mic="${idx}">🎙️ Продиктовать</button>` : ''}
                ${t.score !== null ? `<div class="feedback-box" style="background:rgba(28,176,246,0.1);">${t.score}/100. ${esc(t.feedback)}</div>` : ''}
                ${done ? `<div class="feedback-box" style="background:rgba(88,204,2,0.12);"><strong>Эталон:</strong> ${esc(t.question.modelAnswer)}</div>` : ''}
              </div>
            `;
          }).join('')}

          ${!done ? `
            <button id="mock-submit-btn" class="duo-btn" style="width:100%;" ${checking ? 'disabled' : ''}>
              ${checking ? '⏳ Проверка...' : 'Сдать ответы'}
            </button>
          ` : `<button id="mock-done-btn" class="duo-btn" style="width:100%;">Завершить</button>`}
        </div></div>
      `;

      document.getElementById('close-mock-btn').addEventListener('click', close);
      document.getElementById('mock-submit-btn')?.addEventListener('click', submit);
      document.getElementById('mock-done-btn')?.addEventListener('click', close);

      root.querySelectorAll('[data-mock-input]').forEach((ta) => {
        const i = Number(ta.dataset.mockInput);
        ta.addEventListener('input', () => { tasks[i].answer = ta.value; });
        const mic = root.querySelector(`[data-mock-mic="${i}"]`);
        bindVoiceButton(mic, ta, (val) => { tasks[i].answer = val; });
      });
    }

    root.classList.remove('hidden');
    renderMock();
  }

  // ===== OVERLAY: Exam Prep Wizard (Подготовка к экзамену) =====
  function openExamPrepOverlay() {
    const root = document.getElementById('overlay-root');
    const savedDraft = Store.loadExamDraft();
    const form = savedDraft?.form || {};

    const st = {
      subject: form.subject || '',
      notesText: form.notes || '',
      questionsText: form.questions || '',
      notes: [],
      questionFiles: [],
      generate: form.generate === true,
      count: form.count || 20,
      status: null,
    };

    if (savedDraft?.form) {
      const files = (form.files || []).join(', ');
      showToast(`Есть незаконченная подготовка: готовое не пропадёт.${files ? ' Прикрепите те же файлы: ' + files : ''}`);
    }

    function close() {
      if (st.status) return;
      root.classList.add('hidden');
      root.innerHTML = '';
      render();
    }

    function renderExam() {
      const busy = !!st.status;
      root.innerHTML = `
        <div class="overlay-header"><div class="overlay-header-inner">
          <button id="close-exam-btn" class="icon-btn" ${busy ? 'disabled' : ''}>←</button>
          <h1 class="overlay-title">Подготовка к экзамену</h1>
        </div></div>
        <div class="overlay-body"><div class="overlay-body-inner">
          ${!Store.hasApiKey() ? `
            <button id="exam-set-key-btn" class="duo-btn duo-btn-outlined" style="width:100%; margin-bottom:14px; color:var(--duo-orange-dark);">
              🔑 Указать API-ключ
            </button>
          ` : ''}

          <div class="duo-card" style="margin-bottom:14px;">
            <label class="field-label">Предмет</label>
            <input id="exam-subject" class="duo-input" type="text" value="${esc(st.subject)}" placeholder="Например: Физика, История, Алгоритмы..." />
          </div>

          <div class="duo-card" style="margin-bottom:14px;">
            <div style="font-weight:900; font-size:16px;">1. Конспекты</div>
            <div style="font-size:12.5px; color:var(--subtext); margin-bottom:10px;">PDF, TXT или фото страниц. Можно несколько.</div>
            ${st.notes.map((f, i) => `
              <div class="attachment-tile">
                <span>${f.isImage ? '🖼️' : '📄'}</span>
                <span style="flex:1; font-weight:800; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(f.name)}</span>
                <button class="icon-btn" data-rm-note="${i}">✕</button>
              </div>
            `).join('')}
            <div class="chip-wrap" style="margin-bottom:10px;">
              <label class="preset-chip" style="cursor:pointer;">📎 Добавить файлы<input id="add-note-files" type="file" multiple accept=".pdf,.txt,.md,image/*" style="display:none;" /></label>
              <label class="preset-chip" style="cursor:pointer;">📷 Фото<input id="add-note-cam" type="file" accept="image/*" capture="environment" style="display:none;" /></label>
            </div>
            <textarea id="exam-notes-text" class="duo-textarea" rows="4" placeholder="Или вставьте текст конспекта сюда...">${esc(st.notesText)}</textarea>
          </div>

          <div class="duo-card" style="margin-bottom:16px;">
            <div style="font-weight:900; font-size:16px; margin-bottom:8px;">2. Вопросы</div>
            <div class="segmented">
              <button class="seg-btn ${!st.generate ? 'active' : ''}" data-exmode="false">Мои вопросы</button>
              <button class="seg-btn ${st.generate ? 'active' : ''}" data-exmode="true">Составит ИИ</button>
            </div>
            ${st.generate ? `
              <div class="chip-wrap">
                ${[10, 20, 30, 50].map((n) => `<button class="preset-chip ${st.count === n ? 'active' : ''}" data-excount="${n}">${n} вопросов</button>`).join('')}
              </div>
            ` : `
              <textarea id="exam-q-text" class="duo-textarea" rows="5" placeholder="Каждый вопрос с новой строки:\n1. Что такое ...\n2. Объясните ...">${esc(st.questionsText)}</textarea>
              ${st.questionFiles.map((f, i) => `
                <div class="attachment-tile" style="margin-top:8px;">
                  <span>${f.isImage ? '🖼️' : '📄'}</span>
                  <span style="flex:1; font-weight:800; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(f.name)}</span>
                  <button class="icon-btn" data-rm-qfile="${i}">✕</button>
                </div>
              `).join('')}
              <div class="chip-wrap" style="margin-top:8px;">
                <label class="preset-chip" style="cursor:pointer;">📎 Файл с вопросами<input id="add-q-files" type="file" multiple accept=".pdf,.txt,.md,image/*" style="display:none;" /></label>
              </div>
            `}
          </div>

          ${busy ? `
            <div class="duo-card" style="border-color:var(--duo-blue); margin-bottom:14px; font-weight:800;">
              ⏳ ${esc(st.status)}<br/><span style="font-size:12.5px; color:var(--subtext);">Не закрывайте вкладку.</span>
            </div>
          ` : ''}

          <button id="start-exam-build-btn" class="duo-btn duo-btn-orange" style="width:100%;" ${busy ? 'disabled' : ''}>
            ${busy ? '⏳ Собираем курс...' : '✨ Начать подготовку'}
          </button>
        </div></div>
      `;

      document.getElementById('close-exam-btn')?.addEventListener('click', close);
      document.getElementById('exam-set-key-btn')?.addEventListener('click', openSettingsOverlay);
      document.getElementById('exam-subject')?.addEventListener('input', (e) => { st.subject = e.target.value; });
      document.getElementById('exam-notes-text')?.addEventListener('input', (e) => { st.notesText = e.target.value; });
      document.getElementById('exam-q-text')?.addEventListener('input', (e) => { st.questionsText = e.target.value; });

      root.querySelectorAll('[data-exmode]').forEach((b) => {
        b.addEventListener('click', () => { st.generate = b.dataset.exmode === 'true'; renderExam(); });
      });
      root.querySelectorAll('[data-excount]').forEach((b) => {
        b.addEventListener('click', () => { st.count = Number(b.dataset.excount); renderExam(); });
      });
      root.querySelectorAll('[data-rm-note]').forEach((b) => {
        b.addEventListener('click', () => { st.notes.splice(Number(b.dataset.rmNote), 1); renderExam(); });
      });
      root.querySelectorAll('[data-rm-qfile]').forEach((b) => {
        b.addEventListener('click', () => { st.questionFiles.splice(Number(b.dataset.rmQfile), 1); renderExam(); });
      });

      async function addFiles(inputEl, targetArr) {
        const files = [...(inputEl.files || [])];
        if (!files.length) return;
        showToast('Читаем файлы...');
        for (const f of files) targetArr.push(await AI.readFileAsAttachment(f));
        renderExam();
      }
      document.getElementById('add-note-files')?.addEventListener('change', (e) => addFiles(e.target, st.notes));
      document.getElementById('add-note-cam')?.addEventListener('change', (e) => addFiles(e.target, st.notes));
      document.getElementById('add-q-files')?.addEventListener('change', (e) => addFiles(e.target, st.questionFiles));

      document.getElementById('start-exam-build-btn')?.addEventListener('click', async () => {
        if (!st.notes.length && !st.notesText.trim()) return showToast('Добавьте конспект: файл, фото или текст.');
        if (!st.generate && !st.questionFiles.length && !st.questionsText.trim()) {
          return showToast('Добавьте вопросы или выберите «Составит ИИ».');
        }
        if (!Store.hasApiKey()) return showToast('Сначала укажите API-ключ.');

        const settings = Store.getState().settings;
        if (settings.provider === 'openaiCompatible') {
          for (const f of [...st.notes, ...st.questionFiles]) {
            if (f.isPdf && !f.extractedText) {
              return showToast(`«${f.name}» — скан без текста. Загрузите страницы как фото или переключитесь на Gemini.`);
            }
          }
        }

        const formSnap = {
          subject: st.subject, notes: st.notesText, questions: st.questionsText,
          generate: st.generate, count: st.count,
          files: [...st.notes, ...st.questionFiles].map((f) => f.name),
        };
        st.status = 'Начинаю...';
        renderExam();

        try {
          const result = await AI.buildExamCourse({
            settings,
            subject: st.subject.trim() || 'Экзамен',
            notesText: st.notesText,
            notes: st.notes,
            questionsText: st.questionsText,
            questionFiles: st.questionFiles,
            generateQuestions: st.generate,
            questionCount: st.count,
            draft: Store.loadExamDraft(),
            onDraft: (d) => Store.saveExamDraft({ ...d, form: formSnap }),
            onStatus: (msg) => { st.status = msg; renderExam(); },
          });
          Store.addCourse(result.course);
          if (!result.warning) Store.saveExamDraft(null);
          showToast(result.warning || `Готово! Вопросов: ${result.course.defenseQuestions.length} 🎓`);
          st.status = null;
          ui.activeTab = 'learn';
          close();
        } catch (err) {
          st.status = null;
          renderExam();
          showToast('Не получилось: ' + err.message);
        }
      });
    }

    root.classList.remove('hidden');
    renderExam();
  }

  // ===== MODAL: Course Switcher =====
  function openCourseSwitcherModal() {
    const root = document.getElementById('modal-root');
    const { courses, activeCourseId } = Store.getState();

    root.innerHTML = `
      <div class="modal-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <div style="font-size:18px; font-weight:900;">Ваши курсы и лабораторные</div>
          <button id="close-modal-btn" class="icon-btn">✕</button>
        </div>
        ${courses.map((c) => {
          const sel = c.id === activeCourseId;
          return `
            <div class="duo-card clickable" data-pick-course="${esc(c.id)}" style="padding:12px; margin-bottom:10px; ${sel ? `border-color:${esc(c.colorHex)};` : ''}">
              <div style="display:flex; align-items:center; gap:12px;">
                <span style="font-size:26px;">${esc(c.emoji)}</span>
                <div style="flex:1; min-width:0;">
                  <div style="font-weight:900; font-size:12.5px; color:${esc(c.colorHex)};">${esc(c.subject)}</div>
                  <div style="font-weight:800; font-size:15px;">${esc(c.title)}</div>
                </div>
                ${sel ? `<span style="color:${esc(c.colorHex)}; font-size:20px;">✓</span>` : ''}
              </div>
            </div>
          `;
        }).join('')}
        <div class="btn-row" style="margin-top:8px;">
          <button id="modal-import-btn" class="duo-btn duo-btn-blue duo-btn-sm">＋ Методичка</button>
          <button id="modal-exam-btn" class="duo-btn duo-btn-orange duo-btn-sm">🎓 Экзамен</button>
        </div>
      </div>
    `;
    root.classList.remove('hidden');

    function close() { root.classList.add('hidden'); root.innerHTML = ''; }
    root.addEventListener('click', (e) => { if (e.target === root) close(); }, { once: true });
    document.getElementById('close-modal-btn')?.addEventListener('click', close);
    document.getElementById('modal-import-btn')?.addEventListener('click', () => { close(); openImportOverlay(); });
    document.getElementById('modal-exam-btn')?.addEventListener('click', () => { close(); openExamPrepOverlay(); });
    root.querySelectorAll('[data-pick-course]').forEach((el) => {
      el.addEventListener('click', () => {
        ui.shuffledOrder = null;
        Store.selectCourse(el.dataset.pickCourse);
        close();
      });
    });
  }

  // ===== MODAL: Protocol Cell Editor =====
  function openCellEditModal(colName, currentVal, onSave) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-card">
        <div style="font-size:17px; font-weight:900; margin-bottom:12px;">Изменить: ${esc(colName)}</div>
        <input id="cell-edit-input" class="duo-input" type="text" value="${esc(currentVal)}" />
        <div class="btn-row" style="margin-top:14px;">
          <button id="cell-cancel-btn" class="duo-btn duo-btn-outlined duo-btn-sm">Отмена</button>
          <button id="cell-save-btn" class="duo-btn duo-btn-sm">Сохранить</button>
        </div>
      </div>
    `;
    root.classList.remove('hidden');
    const inp = document.getElementById('cell-edit-input');
    inp.focus();
    inp.select();

    function close() { root.classList.add('hidden'); root.innerHTML = ''; }
    document.getElementById('cell-cancel-btn').addEventListener('click', close);
    document.getElementById('cell-save-btn').addEventListener('click', () => { onSave(inp.value.trim()); close(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { onSave(inp.value.trim()); close(); } });
  }

  // ===== OVERLAY: Interactive Lesson Player =====
  function openLessonOverlay(course, lesson) {
    const root = document.getElementById('overlay-root');
    const exercises = lesson.exercises || [];
    if (!exercises.length) return showToast('В этом уроке пока нет упражнений.');

    const st = {
      idx: 0, correctCount: 0, checked: false, isCorrect: false, finished: false, showHint: false,
      feedback: '', selectedOption: null, selectedBool: null, pickedTokens: [], inputText: '',
      selectedLeft: null, matchedPairs: {}, shuffledRight: [],
    };

    function prepExercise() {
      const ex = exercises[st.idx];
      st.checked = false; st.isCorrect = false; st.showHint = false; st.feedback = '';
      st.selectedOption = null; st.selectedBool = null; st.pickedTokens = []; st.inputText = '';
      st.selectedLeft = null; st.matchedPairs = {};
      st.shuffledRight = ex.type === 'matchingPairs' ? Object.values(ex.pairs || {}).sort(() => Math.random() - 0.5) : [];
    }

    function canCheck(ex) {
      if (ex.type === 'theoryCard') return true;
      if (ex.type === 'multipleChoice') return st.selectedOption !== null;
      if (ex.type === 'trueFalse') return st.selectedBool !== null;
      if (ex.type === 'fillBlank') return st.pickedTokens.length > 0;
      if (ex.type === 'numericCalculation' || ex.type === 'openAnswer') return st.inputText.trim().length > 0;
      if (ex.type === 'matchingPairs') return Object.keys(st.matchedPairs).length === Object.keys(ex.pairs || {}).length;
      return false;
    }

    function checkAnswer() {
      const ex = exercises[st.idx];
      if (ex.type === 'theoryCard') { st.correctCount++; return goNext(); }

      let ok = false;
      if (ex.type === 'multipleChoice') ok = st.selectedOption === ex.correctIndex;
      else if (ex.type === 'trueFalse') ok = st.selectedBool === ex.correctBool;
      else if (ex.type === 'fillBlank') ok = st.pickedTokens.join(' ').trim().toLowerCase() === (ex.correctTokens || []).join(' ').trim().toLowerCase();
      else if (ex.type === 'numericCalculation') {
        const parsed = parseFloat(st.inputText.trim().replace(',', '.'));
        if (!Number.isNaN(parsed) && typeof ex.expectedNumber === 'number') {
          ok = Math.abs(parsed - ex.expectedNumber) <= (ex.tolerance ?? 0.6);
        }
      } else if (ex.type === 'matchingPairs') {
        const entries = Object.entries(ex.pairs || {});
        ok = entries.length > 0 && entries.every(([k, v]) => st.matchedPairs[k] === v);
      } else if (ex.type === 'openAnswer') {
        const txt = st.inputText.trim().toLowerCase();
        const kws = ex.rubricKeywords || [];
        ok = kws.length === 0 ? txt.length >= 8 : kws.some((kw) => txt.includes(kw.toLowerCase()));
      }

      st.checked = true;
      st.isCorrect = ok;
      if (ok) {
        st.correctCount++;
        st.feedback = ex.explanation || 'Отлично! Всё верно.';
      } else {
        Store.loseHeart();
        let fb = '';
        if (ex.type === 'numericCalculation' && ex.expectedNumber != null) fb += `Ожидаемый результат: ${ex.expectedNumber} ${ex.unit || ''}\n`;
        else if (ex.type === 'multipleChoice' && ex.options?.[ex.correctIndex] != null) fb += `Правильный ответ: ${ex.options[ex.correctIndex]}\n`;
        else if (ex.type === 'fillBlank') fb += `Правильный порядок: ${(ex.correctTokens || []).join(' ')}\n`;
        if (ex.explanation) fb += ex.explanation;
        st.feedback = fb.trim();
      }
      renderLesson();
    }

    function goNext() {
      if (st.idx + 1 >= exercises.length) {
        Store.completeLesson(lesson.id, lesson.xpReward || 25);
        st.finished = true;
        renderLesson();
      } else {
        st.idx++;
        prepExercise();
        renderLesson();
      }
    }

    function close() { root.classList.add('hidden'); root.innerHTML = ''; render(); }

    function badgeLabel(type) {
      return ({
        theoryCard: '📖 ТЕОРИЯ', multipleChoice: '☑️ ВЫБЕРИТЕ ОТВЕТ', trueFalse: '⚖️ ВЕРНО ИЛИ НЕВЕРНО',
        fillBlank: '🧩 СОБЕРИТЕ ФОРМУЛУ', numericCalculation: '🔢 РАСЧЁТ ПО ПРОТОКОЛУ',
        matchingPairs: '🔗 СОПОСТАВЬТЕ ПАРЫ', openAnswer: '✍️ ПРАКТИКА',
      })[type] || 'ЗАДАНИЕ';
    }

    function renderLesson() {
      if (st.finished) {
        const accuracy = Math.round((st.correctCount / exercises.length) * 100);
        root.innerHTML = `
          <div class="overlay-body" style="display:flex; align-items:center; justify-content:center;">
            <div class="overlay-body-inner completion-screen">
              <div class="trophy-circle">🏆</div>
              <h1 style="font-size:28px; font-weight:900; margin:0 0 8px;">Урок пройден!</h1>
              <div style="font-size:16px; font-weight:700; color:var(--subtext); margin-bottom:26px;">${esc(lesson.title)}</div>
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:14px; max-width:360px; margin:0 auto 28px;">
                <div class="duo-card" style="border-color:var(--duo-gold);">
                  <div style="font-weight:800; font-size:13px;">Опыт</div>
                  <div style="font-size:24px; font-weight:900; color:var(--duo-gold-dark); margin-top:4px;">+${lesson.xpReward || 25} XP</div>
                </div>
                <div class="duo-card" style="border-color:var(--duo-green);">
                  <div style="font-weight:800; font-size:13px;">Точность</div>
                  <div style="font-size:24px; font-weight:900; color:var(--duo-green-dark); margin-top:4px;">${accuracy}%</div>
                </div>
              </div>
              <button id="finish-lesson-btn" class="duo-btn" style="width:100%; max-width:360px;">К карте обучения</button>
            </div>
          </div>`;
        document.getElementById('finish-lesson-btn').addEventListener('click', close);
        return;
      }

      const ex = exercises[st.idx];
      const pct = Math.round(((st.idx + (st.checked ? 1 : 0)) / exercises.length) * 100);
      const hearts = Store.getState().progress.hearts;

      let widgetHtml = '';
      if (ex.type === 'theoryCard') {
        widgetHtml = `<div class="duo-card" style="border-color:rgba(28,176,246,0.5);">${MD.render(ex.theoryBody || ex.explanation)}</div>`;
      } else if (ex.type === 'multipleChoice') {
        widgetHtml = (ex.options || []).map((opt, i) => {
          let style = '';
          if (st.checked) {
            if (i === ex.correctIndex) style = 'border-color:var(--duo-green); background:rgba(88,204,2,0.14);';
            else if (i === st.selectedOption) style = 'border-color:var(--duo-red); background:rgba(255,75,75,0.14);';
          } else if (i === st.selectedOption) {
            style = 'border-color:var(--duo-blue); background:rgba(28,176,246,0.1);';
          }
          return `<div class="duo-card clickable mc-option ${st.selectedOption === i ? 'selected' : ''}" data-mc="${i}" style="${style}"><div class="mc-num">${i + 1}</div><div style="font-size:15.5px; font-weight:700;">${esc(opt)}</div></div>`;
        }).join('');
      } else if (ex.type === 'trueFalse') {
        widgetHtml = `
          <div class="tf-grid">
            <div class="duo-card clickable tf-card" data-tf="true" style="${st.selectedBool === true ? 'border-color:var(--duo-blue); background:rgba(28,176,246,0.12);' : ''}">
              <div style="font-size:36px;">✅</div><div style="font-weight:900; font-size:16px; margin-top:8px;">ВЕРНО</div>
            </div>
            <div class="duo-card clickable tf-card" data-tf="false" style="${st.selectedBool === false ? 'border-color:var(--duo-blue); background:rgba(28,176,246,0.12);' : ''}">
              <div style="font-size:36px;">❌</div><div style="font-weight:900; font-size:16px; margin-top:8px;">НЕВЕРНО</div>
            </div>
          </div>`;
      } else if (ex.type === 'fillBlank') {
        const pickedHtml = st.pickedTokens.length
          ? st.pickedTokens.map((t, idx) => `<button class="token-chip picked" data-unpick="${idx}" ${st.checked ? 'disabled' : ''}>${esc(t)}</button>`).join('')
          : `<span style="color:var(--subtext); font-weight:700;">Нажимайте на блоки ниже, чтобы собрать ответ...</span>`;
        const bankHtml = (ex.wordBank || []).map((token) => {
          const used = st.pickedTokens.filter((t) => t === token).length;
          const totalCount = ex.wordBank.filter((t) => t === token).length;
          return `<button class="token-chip" data-pick-token="${esc(token)}" ${st.checked || used >= totalCount ? 'disabled' : ''}>${esc(token)}</button>`;
        }).join('');
        widgetHtml = `<div class="duo-card token-slot" style="border-color:rgba(28,176,246,0.5); margin-bottom:16px;">${pickedHtml}</div><div style="display:flex; flex-wrap:wrap; gap:10px;">${bankHtml}</div>`;
      } else if (ex.type === 'numericCalculation') {
        widgetHtml = `
          <div style="display:flex; align-items:center; gap:10px;">
            <input id="num-input" class="duo-input" type="text" inputmode="decimal" placeholder="Введите число..." value="${esc(st.inputText)}" ${st.checked ? 'disabled' : ''} style="font-size:22px; font-weight:900;" />
            ${ex.unit ? `<span style="font-size:18px; font-weight:900; color:var(--duo-blue); flex-shrink:0;">${esc(ex.unit)}</span>` : ''}
          </div>
          <div style="font-size:12.5px; color:var(--subtext); margin-top:8px;">Допустимая погрешность округления: ±${ex.tolerance ?? 0.6} ${esc(ex.unit || '')}</div>`;
      } else if (ex.type === 'matchingPairs') {
        const leftKeys = Object.keys(ex.pairs || {});
        widgetHtml = `
          <div style="font-size:13.5px; font-weight:700; margin-bottom:12px;">Выберите элемент слева, затем его пару справа:</div>
          <div class="pairs-grid">
            <div class="pairs-col">
              ${leftKeys.map((k) => {
                const matched = st.matchedPairs[k] !== undefined;
                const sel = st.selectedLeft === k;
                const style = matched ? 'border-color:var(--duo-green); background:rgba(88,204,2,0.14);' : (sel ? 'border-color:var(--duo-blue); background:rgba(28,176,246,0.14);' : '');
                return `<button class="duo-card pair-btn" data-pair-left="${esc(k)}" style="${style}" ${matched || st.checked ? 'disabled' : ''}>${esc(k)}</button>`;
              }).join('')}
            </div>
            <div class="pairs-col">
              ${st.shuffledRight.map((v) => {
                const matched = Object.values(st.matchedPairs).includes(v);
                return `<button class="duo-card pair-btn" data-pair-right="${esc(v)}" style="${matched ? 'border-color:var(--duo-green); background:rgba(88,204,2,0.14);' : ''}" ${matched || st.checked || !st.selectedLeft ? 'disabled' : ''}>${esc(v)}</button>`;
              }).join('')}
            </div>
          </div>`;
      } else if (ex.type === 'openAnswer') {
        widgetHtml = `<textarea id="open-input" class="duo-textarea" rows="5" placeholder="Напишите ваш ответ или фрагмент кода..." ${st.checked ? 'disabled' : ''}>${esc(st.inputText)}</textarea>`;
      }

      const footerHtml = st.checked
        ? `<div class="lesson-footer ${st.isCorrect ? 'correct' : 'wrong'}"><div class="lesson-footer-inner">
            <div style="font-size:19px; font-weight:900; color:${st.isCorrect ? 'var(--duo-green-dark)' : 'var(--duo-red-dark)'}; margin-bottom:6px;">${st.isCorrect ? '✅ Отлично!' : '❌ Почти получилось!'}</div>
            ${st.feedback ? `<div style="font-size:14.5px; font-weight:700; margin-bottom:12px; white-space:pre-wrap;">${esc(st.feedback)}</div>` : ''}
            <button id="lesson-next-btn" class="duo-btn ${st.isCorrect ? '' : 'duo-btn-red'}" style="width:100%;">Продолжить</button>
          </div></div>`
        : `<div class="lesson-footer"><div class="lesson-footer-inner">
            <button id="lesson-check-btn" class="duo-btn" style="width:100%;" ${canCheck(ex) ? '' : 'disabled'}>${ex.type === 'theoryCard' ? 'Понятно, дальше!' : 'Проверить'}</button>
          </div></div>`;

      root.innerHTML = `
        <div class="overlay-header"><div class="overlay-header-inner">
          <button id="close-lesson-btn" class="icon-btn">✕</button>
          <div class="progress-track" style="height:14px; flex:1;"><div class="progress-fill" style="width:${pct}%;"></div></div>
          <span class="stat-chip hearts">❤️ ${hearts}</span>
        </div></div>
        <div class="overlay-body"><div class="overlay-body-inner">
          <div class="exercise-badge">${badgeLabel(ex.type)}</div>
          <h2 class="exercise-prompt">${esc(ex.prompt)}</h2>
          ${ex.formula ? `<div class="formula-box" style="text-align:center;">${esc(ex.formula)}</div>` : ''}
          ${widgetHtml}
          ${ex.hint && !st.checked ? `
            <div style="margin-top:14px;">
              <button id="lesson-hint-btn" class="text-btn">💡 ${st.showHint ? 'Скрыть подсказку' : 'Показать подсказку'}</button>
              ${st.showHint ? `<div class="hint-box">${esc(ex.hint)}</div>` : ''}
            </div>
          ` : ''}
        </div></div>
        ${footerHtml}
      `;

      document.getElementById('close-lesson-btn')?.addEventListener('click', close);
      document.getElementById('lesson-check-btn')?.addEventListener('click', checkAnswer);
      document.getElementById('lesson-next-btn')?.addEventListener('click', goNext);
      document.getElementById('lesson-hint-btn')?.addEventListener('click', () => { st.showHint = !st.showHint; renderLesson(); });

      root.querySelectorAll('[data-mc]').forEach((el) => el.addEventListener('click', () => { if (!st.checked) { st.selectedOption = Number(el.dataset.mc); renderLesson(); } }));
      root.querySelectorAll('[data-tf]').forEach((el) => el.addEventListener('click', () => { if (!st.checked) { st.selectedBool = el.dataset.tf === 'true'; renderLesson(); } }));
      root.querySelectorAll('[data-pick-token]').forEach((el) => el.addEventListener('click', () => { if (!st.checked) { st.pickedTokens.push(el.dataset.pickToken); renderLesson(); } }));
      root.querySelectorAll('[data-unpick]').forEach((el) => el.addEventListener('click', () => { if (!st.checked) { st.pickedTokens.splice(Number(el.dataset.unpick), 1); renderLesson(); } }));

      const numInp = document.getElementById('num-input');
      if (numInp) {
        numInp.addEventListener('input', () => { st.inputText = numInp.value; document.getElementById('lesson-check-btn').disabled = !canCheck(ex); });
        numInp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && canCheck(ex)) checkAnswer(); });
      }
      const openInp = document.getElementById('open-input');
      if (openInp) openInp.addEventListener('input', () => { st.inputText = openInp.value; document.getElementById('lesson-check-btn').disabled = !canCheck(ex); });

      root.querySelectorAll('[data-pair-left]').forEach((el) => el.addEventListener('click', () => { st.selectedLeft = el.dataset.pairLeft; renderLesson(); }));
      root.querySelectorAll('[data-pair-right]').forEach((el) => el.addEventListener('click', () => {
        const left = st.selectedLeft;
        const right = el.dataset.pairRight;
        if (!left) return;
        if (ex.pairs[left] === right) { st.matchedPairs[left] = right; st.selectedLeft = null; }
        else { showToast('Не совпадает — попробуйте другую пару!'); st.selectedLeft = null; }
        renderLesson();
      }));
    }

    prepExercise();
    root.classList.remove('hidden');
    renderLesson();
  }

  // ===== OVERLAY: Import Course Wizard =====
  function openImportOverlay() {
    const root = document.getElementById('overlay-root');
    const st = {
      subject: 'Физика / БЖД / АиП', workType: 'Лабораторная работа',
      manualNote: '', protocolNote: '', manualFile: null, protocolFile: null, generating: false,
    };
    const workTypes = ['Лабораторная работа', 'Практическая работа', 'Курсовая работа', 'Подготовка к экзамену / зачёту', 'Домашнее задание'];

    function close() { root.classList.add('hidden'); root.innerHTML = ''; render(); }

    function renderImport() {
      root.innerHTML = `
        <div class="overlay-header"><div class="overlay-header-inner">
          <button id="close-import-btn" class="icon-btn">←</button>
          <h1 class="overlay-title">Новый курс из методички</h1>
        </div></div>
        <div class="overlay-body"><div class="overlay-body-inner">
          ${!Store.hasApiKey() ? `
            <div id="imp-go-settings" class="duo-card clickable" style="border-color:var(--duo-orange); margin-bottom:14px; display:flex; gap:10px; align-items:center;">
              <span style="font-size:26px;">⚠️</span>
              <div style="font-weight:800; font-size:13.5px;">Не указан API-ключ нейросети. Нажмите сюда, чтобы ввести ключ Gemini или OpenAI-совместимого API.</div>
            </div>
          ` : ''}

          <div class="duo-card" style="margin-bottom:14px;">
            <div style="font-weight:900; font-size:16px; margin-bottom:10px;">1. Предмет и тип работы</div>
            <label class="field-label">Предмет</label>
            <input id="imp-subject" class="duo-input" type="text" value="${esc(st.subject)}" style="margin-bottom:12px;" />
            <label class="field-label">Тип работы</label>
            <select id="imp-worktype" class="duo-select">${workTypes.map((w) => `<option value="${esc(w)}" ${w === st.workType ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select>
          </div>

          <div class="duo-card" style="margin-bottom:14px;">
            <div style="font-weight:900; font-size:16px; margin-bottom:4px;">2. Методичка (PDF, фото или текст)</div>
            <div style="font-size:12.5px; color:var(--subtext); margin-bottom:10px;">Gemini API читает PDF напрямую. Для OpenAI/DeepSeek текст извлекается автоматически.</div>
            ${st.manualFile ? `<div class="attachment-tile"><span>${st.manualFile.isPdf ? '📄' : '🖼️'}</span><span style="flex:1; font-weight:800;">${esc(st.manualFile.name)}</span><button id="rm-manual-file" class="icon-btn">✕</button></div>` : ''}
            <div class="btn-row" style="margin-bottom:12px;">
              <label class="duo-btn duo-btn-blue duo-btn-sm" style="cursor:pointer;">📄 Выбрать PDF / файл<input id="pick-manual-file" type="file" accept=".pdf,.txt,.md,.cpp,.py,.json,image/*" style="display:none;" /></label>
              <label class="duo-btn duo-btn-outlined duo-btn-sm" style="cursor:pointer;">📷 Фото<input id="pick-manual-photo" type="file" accept="image/*" style="display:none;" /></label>
            </div>
            <textarea id="imp-manual-note" class="duo-textarea" rows="3" placeholder="Опционально: вставьте текст задания или номер варианта...">${esc(st.manualNote)}</textarea>
          </div>

          <div class="duo-card" style="margin-bottom:16px;">
            <div style="font-weight:900; font-size:16px; margin-bottom:4px;">3. Протокол измерений / исходные данные</div>
            <div style="font-size:12.5px; color:var(--subtext); margin-bottom:10px;">Прикрепите фото рукописной таблицы — нейросеть перенесёт цифры в таблицу.</div>
            ${st.protocolFile ? `<div class="attachment-tile"><span>${st.protocolFile.isPdf ? '📄' : '🖼️'}</span><span style="flex:1; font-weight:800;">${esc(st.protocolFile.name)}</span><button id="rm-proto-file" class="icon-btn">✕</button></div>` : ''}
            <div class="btn-row" style="margin-bottom:12px;">
              <label class="duo-btn duo-btn-purple duo-btn-sm" style="cursor:pointer;">📷 Фото протокола<input id="pick-proto-photo" type="file" accept="image/*" capture="environment" style="display:none;" /></label>
              <label class="duo-btn duo-btn-outlined duo-btn-sm" style="cursor:pointer;">📎 Файл / PDF<input id="pick-proto-file" type="file" accept=".pdf,image/*,.txt,.csv" style="display:none;" /></label>
            </div>
            <textarea id="imp-proto-note" class="duo-textarea" rows="3" placeholder="Или введите вариант / данные вручную...">${esc(st.protocolNote)}</textarea>
          </div>

          ${st.generating ? `<div class="duo-card" style="border-color:var(--duo-blue); margin-bottom:14px; font-weight:800;">⏳ Анализируем методичку и протокол, строим уроки от простого к сложному...</div>` : ''}
          <button id="generate-course-btn" class="duo-btn" style="width:100%;" ${st.generating ? 'disabled' : ''}>${st.generating ? '⏳ Генерация...' : '✨ Создать интерактивный курс ИИ'}</button>
        </div></div>
      `;

      document.getElementById('close-import-btn')?.addEventListener('click', close);
      document.getElementById('imp-go-settings')?.addEventListener('click', openSettingsOverlay);
      document.getElementById('imp-subject')?.addEventListener('input', (e) => { st.subject = e.target.value; });
      document.getElementById('imp-worktype')?.addEventListener('change', (e) => { st.workType = e.target.value; });
      document.getElementById('imp-manual-note')?.addEventListener('input', (e) => { st.manualNote = e.target.value; });
      document.getElementById('imp-proto-note')?.addEventListener('input', (e) => { st.protocolNote = e.target.value; });
      document.getElementById('rm-manual-file')?.addEventListener('click', () => { st.manualFile = null; renderImport(); });
      document.getElementById('rm-proto-file')?.addEventListener('click', () => { st.protocolFile = null; renderImport(); });

      async function handlePick(el, key) {
        const f = el.files?.[0];
        if (!f) return;
        showToast('Читаем файл...');
        st[key] = await AI.readFileAsAttachment(f);
        renderImport();
      }
      document.getElementById('pick-manual-file')?.addEventListener('change', (e) => handlePick(e.target, 'manualFile'));
      document.getElementById('pick-manual-photo')?.addEventListener('change', (e) => handlePick(e.target, 'manualFile'));
      document.getElementById('pick-proto-photo')?.addEventListener('change', (e) => handlePick(e.target, 'protocolFile'));
      document.getElementById('pick-proto-file')?.addEventListener('change', (e) => handlePick(e.target, 'protocolFile'));

      document.getElementById('generate-course-btn')?.addEventListener('click', async () => {
        if (!st.manualFile && !st.manualNote.trim()) return showToast('Прикрепите методичку или вставьте текст задания.');
        if (!Store.hasApiKey()) return showToast('Сначала укажите API-ключ в настройках!');
        st.generating = true;
        renderImport();
        try {
          const course = await AI.generateCourseFromDocuments({
            settings: Store.getState().settings,
            subject: st.subject.trim() || 'Учебная дисциплина',
            workType: st.workType,
            manualTextNote: st.manualNote,
            protocolTextNote: st.protocolNote,
            manualFile: st.manualFile,
            protocolFile: st.protocolFile,
          });
          Store.addCourse(course);
          showToast(`Курс «${course.title}» готов! 🎉`);
          ui.activeTab = 'learn';
          close();
        } catch (err) {
          showToast('Ошибка генерации: ' + err.message);
          st.generating = false;
          renderImport();
        }
      });
    }

    root.classList.remove('hidden');
    renderImport();
  }

  // ===== OVERLAY: Report Builder =====
  function openReportOverlay(course) {
    const root = document.getElementById('overlay-root');
    let generatingConclusion = false;

    function close() { root.classList.add('hidden'); root.innerHTML = ''; render(); }

    function renderReport() {
      const freshCourse = Store.getState().courses.find((c) => c.id === course.id) || course;
      const settings = Store.getState().settings;
      const md = Report.buildMarkdownReport(freshCourse, settings);

      root.innerHTML = `
        <div class="overlay-header"><div class="overlay-header-inner">
          <button id="close-report-btn" class="icon-btn">←</button>
          <h1 class="overlay-title">Сборка отчёта</h1>
          <button id="copy-md-btn" class="text-btn">📋 Копировать</button>
        </div></div>
        <div class="overlay-body"><div class="overlay-body-inner">
          <div class="duo-card" style="margin-bottom:16px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <span style="font-weight:900; font-size:16px;">Раздел «Выводы»</span>
              <button id="ai-conclusion-btn" class="text-btn" ${generatingConclusion ? 'disabled' : ''}>
                ${generatingConclusion ? '⏳ Генерируем...' : '✨ Черновик ИИ'}
              </button>
            </div>
            <textarea id="report-conclusion-input" class="duo-textarea" rows="5" placeholder="Опишите выводы по результатам работы...">${esc(freshCourse.reportConclusion || '')}</textarea>
          </div>
          <div class="btn-row" style="margin-bottom:20px;">
            <button id="export-pdf-btn" class="duo-btn">📄 Экспорт PDF (печать)</button>
            <button id="export-md-btn" class="duo-btn duo-btn-blue">⬇️ Скачать .MD</button>
          </div>
          <div class="section-header" style="margin-top:0;"><h2 class="section-title">Предпросмотр отчёта</h2></div>
          <div id="report-preview" class="duo-card">${MD.render(md)}</div>
        </div></div>
      `;

      document.getElementById('close-report-btn').addEventListener('click', close);
      document.getElementById('copy-md-btn').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(Report.buildMarkdownReport(freshCourse, settings)); showToast('Markdown скопирован в буфер ✓'); }
        catch { showToast('Не удалось скопировать'); }
      });
      document.getElementById('report-conclusion-input').addEventListener('input', (e) => {
        Store.updateReportConclusion(freshCourse.id, e.target.value);
        document.getElementById('report-preview').innerHTML = MD.render(Report.buildMarkdownReport(freshCourse, settings));
      });
      document.getElementById('ai-conclusion-btn').addEventListener('click', async () => {
        if (!Store.hasApiKey()) return showToast('Укажите API-ключ в настройках.');
        generatingConclusion = true;
        renderReport();
        try {
          const text = await AI.generateConclusionDraft({ settings, course: freshCourse });
          Store.updateReportConclusion(freshCourse.id, text);
        } catch (err) { showToast('Ошибка: ' + err.message); }
        finally { generatingConclusion = false; renderReport(); }
      });
      document.getElementById('export-pdf-btn').addEventListener('click', () => Report.exportPdf(freshCourse, settings));
      document.getElementById('export-md-btn').addEventListener('click', () => { Report.downloadMarkdown(freshCourse, settings); showToast('Файл .md скачан ✓'); });
    }

    root.classList.remove('hidden');
    renderReport();
  }

  // ===== OVERLAY: Settings =====
  function openSettingsOverlay() {
    const root = document.getElementById('overlay-root');
    const s = { ...Store.getState().settings };
    let showKey = false;
    let testing = false;
    let testResult = null;
    let testSuccess = false;

    const geminiModels = ['gemini-4-hydrogen', 'gemini-4-argon', 'gemini-4-carbon', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
    const openAiPresets = [
      { label: 'OpenAI', url: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
      { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1', model: 'google/gemini-2.5-flash' },
      { label: 'DeepSeek', url: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    ];

    function close() { root.classList.add('hidden'); root.innerHTML = ''; render(); }

    function renderSettings() {
      root.innerHTML = `
        <div class="overlay-header"><div class="overlay-header-inner">
          <button id="close-settings-btn" class="icon-btn">←</button>
          <h1 class="overlay-title">Настройки и API нейросети</h1>
        </div></div>
        <div class="overlay-body"><div class="overlay-body-inner">
          <div class="duo-card" style="margin-bottom:16px;">
            <div style="font-weight:900; font-size:16px; margin-bottom:10px;">Провайдер ИИ</div>
            <div class="segmented">
              <button class="seg-btn ${s.provider === 'gemini' ? 'active' : ''}" data-prov="gemini">✨ Google Gemini</button>
              <button class="seg-btn ${s.provider === 'openaiCompatible' ? 'active' : ''}" data-prov="openaiCompatible">🔌 OpenAI / Прокси</button>
            </div>
            <label class="field-label">${s.provider === 'gemini' ? 'Gemini API Key (AI Studio)' : 'API Key (Bearer token)'}</label>
            <div style="display:flex; gap:8px; margin-bottom:12px;">
              <input id="set-apikey" class="duo-input" type="${showKey ? 'text' : 'password'}" value="${esc(s.apiKey)}" placeholder="Вставьте API-ключ..." />
              <button id="toggle-key-vis" class="duo-btn duo-btn-outlined duo-btn-sm" style="width:48px; padding:0;">${showKey ? '🙈' : '👁️'}</button>
            </div>
            ${s.provider === 'gemini' ? `
              <div class="field-label">Быстрый выбор модели Gemini (с авто-резервом при перегрузке):</div>
              <div class="chip-wrap" style="margin-bottom:12px;">
                ${geminiModels.map((m) => `<button class="preset-chip ${s.model === m ? 'active' : ''}" data-gmodel="${esc(m)}">${esc(m)}</button>`).join('')}
              </div>
            ` : `
              <div class="field-label">Пресеты OpenAI-совместимых API:</div>
              <div class="chip-wrap" style="margin-bottom:12px;">
                ${openAiPresets.map((p, idx) => `<button class="preset-chip" data-preset="${idx}">${esc(p.label)}</button>`).join('')}
              </div>
              <label class="field-label">Base URL</label>
              <input id="set-baseurl" class="duo-input" type="url" value="${esc(s.baseUrl)}" style="margin-bottom:12px;" />
            `}
            <label class="field-label">Имя модели</label>
            <input id="set-model" class="duo-input" type="text" value="${esc(s.model)}" style="margin-bottom:14px;" />
            <button id="test-conn-btn" class="duo-btn duo-btn-blue duo-btn-sm" style="width:100%;" ${testing ? 'disabled' : ''}>
              ${testing ? '⏳ Проверяем...' : '📡 Проверить подключение'}
            </button>
            ${testResult ? `<div class="feedback-box" style="background:${testSuccess ? 'rgba(88,204,2,0.14)' : 'rgba(255,75,75,0.14)'}; color:${testSuccess ? 'var(--duo-green-dark)' : 'var(--duo-red-dark)'};">${esc(testResult)}</div>` : ''}
          </div>

          <div class="duo-card" style="margin-bottom:18px;">
            <div style="font-weight:900; font-size:16px; margin-bottom:10px;">Профиль студента (для отчётов)</div>
            <label class="field-label">Фамилия И.О.</label>
            <input id="set-name" class="duo-input" type="text" value="${esc(s.studentName)}" style="margin-bottom:10px;" />
            <label class="field-label">Номер группы</label>
            <input id="set-group" class="duo-input" type="text" value="${esc(s.studentGroup)}" style="margin-bottom:14px;" />
            <label style="display:flex; align-items:center; justify-content:space-between; cursor:pointer; font-weight:800;">
              <span>🌙 Тёмная тема</span>
              <input id="set-dark" type="checkbox" ${s.isDarkMode ? 'checked' : ''} style="width:22px; height:22px; accent-color:var(--duo-green);" />
            </label>
          </div>

          <button id="save-settings-btn" class="duo-btn" style="width:100%;">✓ Сохранить настройки</button>
        </div></div>
      `;

      document.getElementById('close-settings-btn').addEventListener('click', close);
      document.getElementById('set-apikey').addEventListener('input', (e) => { s.apiKey = e.target.value; });
      document.getElementById('toggle-key-vis').addEventListener('click', () => { showKey = !showKey; renderSettings(); });
      document.getElementById('set-model').addEventListener('input', (e) => { s.model = e.target.value; });
      document.getElementById('set-baseurl')?.addEventListener('input', (e) => { s.baseUrl = e.target.value; });
      document.getElementById('set-name').addEventListener('input', (e) => { s.studentName = e.target.value; });
      document.getElementById('set-group').addEventListener('input', (e) => { s.studentGroup = e.target.value; });
      document.getElementById('set-dark').addEventListener('change', (e) => { s.isDarkMode = e.target.checked; Store.updateSettings({ isDarkMode: s.isDarkMode }); });

      root.querySelectorAll('[data-prov]').forEach((btn) => btn.addEventListener('click', () => {
        s.provider = btn.dataset.prov;
        if (s.provider === 'gemini') s.model = 'gemini-4-hydrogen';
        else { s.baseUrl = 'https://api.openai.com/v1'; s.model = 'gpt-4o-mini'; }
        renderSettings();
      }));
      root.querySelectorAll('[data-gmodel]').forEach((btn) => btn.addEventListener('click', () => { s.model = btn.dataset.gmodel; renderSettings(); }));
      root.querySelectorAll('[data-preset]').forEach((btn) => btn.addEventListener('click', () => {
        const p = openAiPresets[Number(btn.dataset.preset)];
        s.baseUrl = p.url; s.model = p.model; renderSettings();
      }));
      document.getElementById('test-conn-btn').addEventListener('click', async () => {
        testing = true; testResult = null; renderSettings();
        try {
          const reply = await AI.testConnection(s);
          Store.updateSettings(s);
          testSuccess = true;
          testResult = 'Успешно! Ответ модели: ' + reply;
        } catch (err) { testSuccess = false; testResult = err.message; }
        finally { testing = false; renderSettings(); }
      });
      document.getElementById('save-settings-btn').addEventListener('click', () => {
        Store.updateSettings(s);
        showToast('Настройки сохранены ✓');
        close();
      });
    }

    root.classList.remove('hidden');
    renderSettings();
  }

  // ===== Bootstrap =====
  function initApp() {
    Store.init();
    Store.subscribe(() => {
      if (document.getElementById('overlay-root').classList.contains('hidden')) render();
    });

    document.querySelectorAll('.nav-item, .bnav-item').forEach((btn) => {
      btn.addEventListener('click', () => setTab(btn.dataset.tab));
    });
    document.getElementById('sidebar-import-btn')?.addEventListener('click', openImportOverlay);
    document.getElementById('sidebar-exam-btn')?.addEventListener('click', openExamPrepOverlay);
    document.getElementById('sidebar-settings-btn')?.addEventListener('click', openSettingsOverlay);

    render();

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', initApp);
})();
