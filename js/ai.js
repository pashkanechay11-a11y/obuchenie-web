// Multimodal AI service: Gemini Interactions API (with retry & model fallback),
// OpenAI-compatible API, ExamBuilder, and Guided LabHelper
window.LabLingoAI = (function () {
  const GEMINI_FALLBACKS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
  const BUSY_CODES = new Set([429, 500, 502, 503, 504]);

  const difficultyRules = `СЛОЖНОСТЬ РАСТЁТ ПОСТЕПЕННО:
- Уровень 1, первые уроки: для человека, который впервые слышит о теме. Бытовые сравнения, короткие предложения, без формул и жаргона. Карточки 40-80 слов. Только multipleChoice (2-3 варианта) и trueFalse с очевидными ответами.
- Уровень 2: термины и связи между ними (matchingPairs, fillBlank).
- Уровень 3: формулы, методы, разобранные примеры, применение (numericCalculation, если есть расчёты).
- Уровень 4, последние уроки: вопросы как на защите или экзамене (openAnswer).
Один урок — одна новая идея. Не используй то, что ещё не объяснено.`;

  function ensureKey(settings) {
    if (!settings.apiKey || !settings.apiKey.trim()) {
      throw new Error(
        'API-ключ не указан. Откройте «Настройки API» и введите ключ Gemini или OpenAI-совместимого провайдера.'
      );
    }
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function shortenError(body) {
    const s = String(body || '').replace(/\s+/g, ' ').trim();
    return s.length > 260 ? s.slice(0, 260) + '...' : s;
  }

  function extractJsonObject(raw) {
    let cleaned = String(raw || '').trim();
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```[a-zA-Z]*\s*/, '');
      if (cleaned.endsWith('```')) cleaned = cleaned.slice(0, -3);
      cleaned = cleaned.trim();
    }
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) {
      throw new Error('Нейросеть вернула ответ не в формате JSON. Попробуйте повторить генерацию.');
    }
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    throw new Error('Ожидался JSON-объект от нейросети.');
  }

  function extractGeminiText(data) {
    if (typeof data.output_text === 'string' && data.output_text.trim()) return data.output_text;
    if (Array.isArray(data.steps)) {
      let buf = '';
      for (const step of data.steps) {
        if (step && step.type === 'model_output' && Array.isArray(step.content)) {
          for (const item of step.content) {
            if (item && item.type === 'text' && item.text) buf += item.text;
          }
        }
      }
      if (buf.trim()) return buf;
    }
    if (Array.isArray(data.outputs)) {
      let buf = '';
      for (const item of data.outputs) {
        if (!item) continue;
        if (typeof item.text === 'string' && item.text) {
          buf += item.text;
        } else if (Array.isArray(item.content)) {
          for (const part of item.content) {
            if (part && typeof part.text === 'string' && part.text) buf += part.text;
          }
        }
      }
      if (buf.trim()) return buf;
    }
    throw new Error('Модель вернула пустой ответ. Попробуйте ещё раз.');
  }

  async function sendGeminiWithFallback(primaryModel, sendFn) {
    const models = [primaryModel, ...GEMINI_FALLBACKS.filter((m) => m !== primaryModel)];
    const pauses = [3000, 8000];
    let busyResp = null;

    for (const current of models) {
      for (let attempt = 0; attempt <= pauses.length; attempt++) {
        let resp;
        try {
          resp = await sendFn(current);
        } catch (err) {
          if (err && err.name === 'AbortError') break;
          throw err;
        }
        if (resp.status === 404 && current !== primaryModel) break;
        if (!BUSY_CODES.has(resp.status)) return resp;
        busyResp = resp;
        if (attempt < pauses.length) await sleep(pauses[attempt]);
      }
    }

    if (busyResp && busyResp.status === 429) {
      throw new Error(
        'Исчерпан лимит запросов Gemini (429). Подождите несколько минут или до завтра, если закончился дневной лимит.'
      );
    }
    throw new Error(
      'Серверы Gemini сейчас перегружены, запасные модели тоже не ответили. Попробуйте через 10–15 минут.'
    );
  }

  async function callGeminiInteractions({ settings, systemPrompt, userPrompt, attachments = [], expectJson = false }) {
    const url = 'https://generativelanguage.googleapis.com/v1beta/interactions';
    const inputParts = [];
    let extraText = '';

    for (const att of attachments) {
      if (att.isPdf && att.sizeMb <= 14.0) {
        inputParts.push({ type: 'document', data: att.base64Data, mime_type: 'application/pdf' });
      } else if (att.isImage && att.sizeMb <= 14.0) {
        inputParts.push({ type: 'image', data: att.base64Data, mime_type: att.mimeType });
      } else if (att.extractedText) {
        extraText += `\n=== Файл ${att.name} ===\n` + att.extractedText.slice(0, 35000) + '\n';
      }
    }

    const finalPrompt = extraText ? `${userPrompt}\n${extraText}` : userPrompt;
    inputParts.push({ type: 'text', text: finalPrompt });

    const primaryModel = (settings.model || '').trim() || 'gemini-4-hydrogen';

    const resp = await sendGeminiWithFallback(primaryModel, async (modelName) => {
      const body = {
        model: modelName,
        system_instruction: systemPrompt,
        input: inputParts,
        store: false,
      };
      if (expectJson) {
        body.response_format = { type: 'text', mime_type: 'application/json' };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 120000);
      try {
        return await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': settings.apiKey.trim(),
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch (err) {
        if (err && err.name === 'AbortError') throw err;
        throw new Error(
          'Не удалось подключиться к Gemini API (Failed to fetch). Проверьте интернет или VPN (Google API может быть недоступен в регионе без VPN).'
        );
      } finally {
        clearTimeout(timer);
      }
    });

    const text = await resp.text();
    if (!resp.ok) {
      throw new Error(`Ошибка Gemini API (${resp.status}): ${shortenError(text)}`);
    }
    return extractGeminiText(JSON.parse(text));
  }

  async function callOpenAiCompatible({ settings, systemPrompt, userPrompt, attachments = [], expectJson = false }) {
    let base = (settings.baseUrl || '').trim() || 'https://api.openai.com/v1';
    if (base.endsWith('/')) base = base.slice(0, -1);
    const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;

    const contentParts = [];
    let textPrompt = userPrompt;

    for (const att of attachments) {
      if (att.isImage) {
        contentParts.push({
          type: 'image_url',
          image_url: { url: `data:${att.mimeType};base64,${att.base64Data}` },
        });
      } else if (att.extractedText) {
        textPrompt += `\n\n=== Содержимое файла: ${att.name} ===\n` + att.extractedText.slice(0, 28000);
      }
    }

    contentParts.unshift({ type: 'text', text: textPrompt });

    const body = {
      model: (settings.model || '').trim() || 'gpt-4o-mini',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: contentParts.length === 1 ? textPrompt : contentParts },
      ],
      temperature: 0.3,
    };
    if (expectJson) body.response_format = { type: 'json_object' };

    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey.trim()}`,
      },
      body: JSON.stringify(body),
    });

    const text = await resp.text();
    if (!resp.ok) throw new Error(`Ошибка API (${resp.status}): ${shortenError(text)}`);
    const data = JSON.parse(text);
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content === 'string' && content.trim()) return content;
    throw new Error('Не удалось прочитать ответ от OpenAI-совместимого API.');
  }

  async function callModel(opts) {
    ensureKey(opts.settings);
    if (opts.settings.provider === 'gemini') return callGeminiInteractions(opts);
    return callOpenAiCompatible(opts);
  }

  async function completeJson({ settings, systemPrompt, userPrompt, attachments = [] }) {
    const raw = await callModel({ settings, systemPrompt, userPrompt, attachments, expectJson: true });
    return extractJsonObject(raw);
  }

  async function testConnection(settings) {
    const reply = await callModel({
      settings,
      systemPrompt: 'Отвечай кратко на русском языке.',
      userPrompt: 'Подтверди, что подключение работает, одной фразой.',
    });
    return reply.trim();
  }

  function normalizeColor(c) {
    if (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.trim())) return c.trim();
    return '#58CC02';
  }

  function normalizeUnits(rawUnits, idPrefix, fallbackColor) {
    return (rawUnits || []).map((u, ui) => ({
      id: `${idPrefix}_u${ui}`,
      title: u.title || `Раздел ${ui + 1}`,
      description: u.description || '',
      colorHex: normalizeColor(u.colorHex || fallbackColor),
      lessons: (u.lessons || []).map((l, li) => ({
        id: `${idPrefix}_u${ui}_l${li}`,
        title: l.title || `Урок ${li + 1}`,
        subtitle: l.subtitle || '',
        type: l.type || 'theory',
        xpReward: Number(l.xpReward) || 25,
        exercises: (l.exercises || []).map((e, ei) => ({
          id: e.id || `e_${ui}_${li}_${ei}`,
          type: e.type || 'multipleChoice',
          prompt: e.prompt || '',
          theoryBody: e.theoryBody || '',
          formula: e.formula || '',
          options: Array.isArray(e.options) ? e.options : [],
          correctIndex: typeof e.correctIndex === 'number' ? e.correctIndex : 0,
          correctBool: typeof e.correctBool === 'boolean' ? e.correctBool : true,
          wordBank: Array.isArray(e.wordBank) ? e.wordBank : [],
          correctTokens: Array.isArray(e.correctTokens) ? e.correctTokens : [],
          expectedNumber: typeof e.expectedNumber === 'number' ? e.expectedNumber : null,
          tolerance: typeof e.tolerance === 'number' ? e.tolerance : 0.6,
          unit: e.unit || '',
          pairs: e.pairs && typeof e.pairs === 'object' ? e.pairs : {},
          rubricKeywords: Array.isArray(e.rubricKeywords) ? e.rubricKeywords : [],
          hint: e.hint || '',
          explanation: e.explanation || '',
        })),
      })),
    }));
  }

  async function generateCourseFromDocuments({
    settings, subject, workType, manualTextNote, protocolTextNote, manualFile, protocolFile,
  }) {
    const systemPrompt = `Ты — методист университета и разработчик интерактивных курсов в стиле Duolingo (приложение LabLingo).
Твоя задача: проанализировать загруженную студентом методичку и протокол (включая рукописные таблицы на фото!) и вернуть СТРОГО валидный JSON без markdown-обёрток.

Требования к JSON:
1. Создай 4 раздела (units), каждый — следующая ступень сложности:
   - Раздел 1: С самого нуля, простыми словами
   - Раздел 2: Основные понятия и формулы
   - Раздел 3: Практика по протоколу и данным студента
   - Раздел 4: Защита и оформление отчёта
2. В каждом разделе 2-3 урока (lessons). Каждый урок начинается с 1-3 карточек theoryCard, после них 3-5 упражнений. Цель — НАУЧИТЬ, а не только проверить.
   У каждого упражнения explanation объясняет, ПОЧЕМУ ответ такой. Не выдумывай требования и данные, которых нет в методичке.
${difficultyRules}
3. Извлеки ВСЕ данные протокола в объект protocol (headers, rows, metadata). Если протокол не приложен — создай шаблон таблицы из методички.
4. Создай 4-6 конкретных пошаговых заданий выполнения работы (labSteps) с формулами и подсказками.
5. Извлеки чек-лист требований к отчёту из методички (reportRequirements).
6. Извлеки 6-10 контрольных вопросов для защиты (defenseQuestions) с эталонными краткими ответами.
7. Все тексты — на русском языке, точно по методичке и данным протокола.

Схема JSON:
{
  "title": "Краткое название работы",
  "subject": "Предмет",
  "workType": "Лабораторная работа",
  "university": "Вуз",
  "description": "1-2 предложения о цели работы",
  "emoji": "🧪",
  "colorHex": "#58CC02",
  "manualSummary": "Краткий конспект ключевых формул и понятий (Markdown)",
  "protocol": {"title": "...", "headers": ["..."], "rows": [["..."]], "metadata": {}, "notes": ""},
  "units": [{"title": "...", "description": "...", "colorHex": "#58CC02", "lessons": [{"title": "...", "subtitle": "...", "type": "theory|practice|labStep|defense", "xpReward": 25, "exercises": [{"id": "e1", "type": "theoryCard|multipleChoice|trueFalse|fillBlank|numericCalculation|matchingPairs|openAnswer", "prompt": "...", "theoryBody": "...", "formula": "", "options": [], "correctIndex": 0, "correctBool": true, "wordBank": [], "correctTokens": [], "expectedNumber": null, "tolerance": 0.6, "unit": "", "pairs": {}, "rubricKeywords": [], "hint": "", "explanation": "..."}]}]}],
  "labSteps": [{"id": "s1", "order": 1, "title": "...", "description": "...", "formula": "", "expectedHint": "", "stepType": "calculation|code|diagram|text"}],
  "reportRequirements": [{"id": "r1", "title": "...", "details": ""}],
  "defenseQuestions": [{"id": "dq1", "topic": "...", "question": "...", "modelAnswer": "..."}]
}`;

    let userPrompt = `Предмет: ${subject}\nТип работы: ${workType}\nСтудент: ${settings.studentName}, группа ${settings.studentGroup}`;
    if (manualTextNote?.trim()) userPrompt += `\n\nКомментарий / текст методички:\n${manualTextNote.trim()}`;
    if (protocolTextNote?.trim()) userPrompt += `\n\nКомментарий / данные протокола:\n${protocolTextNote.trim()}`;
    userPrompt += '\n\nПроанализируй приложенные файлы и верни СТРОГО один JSON-объект по схеме.';

    const attachments = [manualFile, protocolFile].filter(Boolean);
    const map = await completeJson({ settings, systemPrompt, userPrompt, attachments });
    const id = 'course_' + Math.random().toString(36).slice(2, 10);
    const excerpt = manualFile?.extractedText ? manualFile.extractedText.slice(0, 6000) : (manualTextNote || '');

    return {
      id,
      title: map.title || 'Новый курс',
      subject: map.subject || subject,
      workType: map.workType || workType,
      university: map.university || '',
      description: map.description || '',
      colorHex: normalizeColor(map.colorHex),
      emoji: map.emoji || '📘',
      createdAt: new Date().toISOString(),
      examDate: '',
      manualSummary: map.manualSummary || '',
      rawManualExcerpt: excerpt,
      reportConclusion: '',
      isDemo: false,
      protocol: map.protocol || null,
      units: normalizeUnits(map.units, id, map.colorHex),
      labSteps: (map.labSteps || []).map((s, si) => ({
        id: s.id || `${id}_s${si + 1}`,
        order: Number(s.order) || si + 1,
        title: s.title || `Шаг ${si + 1}`,
        description: s.description || '',
        formula: s.formula || '',
        expectedHint: s.expectedHint || '',
        stepType: s.stepType || 'text',
        userAnswer: '',
        isCompleted: false,
        aiFeedback: '',
      })),
      reportRequirements: (map.reportRequirements || []).map((r, ri) => ({
        id: r.id || `${id}_r${ri + 1}`,
        title: r.title || '',
        details: r.details || '',
        isChecked: false,
      })),
      defenseQuestions: (map.defenseQuestions || []).map((q, qi) => ({
        id: q.id || `${id}_dq${qi + 1}`,
        topic: q.topic || 'Общее',
        question: q.question || '',
        modelAnswer: q.modelAnswer || '',
        userAnswer: '',
        lastScore: null,
        aiFeedback: '',
        box: 0,
        due: '',
        learnedOn: '',
      })),
    };
  }

  // ===== Exam Builder (batched, resumable with draft) =====
  function parseQuestionsList(text) {
    const marker = /^\s*(?:(?:вопрос\s*)?\d{1,3}\s*[.)]|[-•*])\s+/i;
    const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const numbered = lines.filter((l) => marker.test(l)).length >= 2;
    const result = [];
    for (const line of lines) {
      if (marker.test(line)) result.push(line.replace(marker, ''));
      else if (numbered && result.length) result[result.length - 1] += ' ' + line;
      else if (!numbered) result.push(line);
    }
    return result;
  }

  function signature(parts) {
    let hash = 0x811c9dc5;
    const str = parts.join('\u0001');
    for (let i = 0; i < str.length; i++) {
      hash = Math.imul(hash ^ str.charCodeAt(i), 0x01000193) >>> 0;
    }
    return String(hash);
  }

  async function buildExamCourse({
    settings, subject, notesText, notes, questionsText, questionFiles,
    generateQuestions, questionCount, onStatus, draft, onDraft,
  }) {
    const key = signature([
      subject,
      (notesText || '').trim(),
      (questionsText || '').trim(),
      generateQuestions,
      generateQuestions ? questionCount : 0,
      ...[...notes, ...questionFiles].map((f) => (f.isImage ? 'image' : `${f.name}:${f.base64Data.length}`)),
    ]);

    let workDraft = draft && draft.key === key ? { ...draft } : { key };
    const keep = (k, v) => {
      workDraft[k] = v;
      if (onDraft) onDraft(workDraft);
    };

    const retrying = async (systemPrompt, userPrompt, attachments) => {
      try {
        return await completeJson({ settings, systemPrompt, userPrompt, attachments });
      } catch {
        return await completeJson({ settings, systemPrompt, userPrompt, attachments });
      }
    };

    let context = `Предмет: ${subject}\n`;
    if (notesText && notesText.trim()) context += `\nКонспект (текст):\n${notesText.trim()}\n`;

    let questions = [];
    if (generateQuestions) {
      const result = Array.isArray(workDraft.generated) ? [...workDraft.generated] : [];
      const seen = new Set(result.map((q) => q.question.toLowerCase()));
      const rounds = Math.ceil(questionCount / 10) + 2;
      for (let round = 0; round < rounds && result.length < questionCount; round++) {
        onStatus(`Составляю вопросы: ${result.length} из ${questionCount}...`);
        const need = Math.min(10, questionCount - result.length);
        const map = await retrying(
          'Ты экзаменатор вуза. Составь вопросы СТРОГО по конспектам: сначала простые (определения), потом на понимание, в конце сложные. ' +
            'Не повторяй уже заданные. Верни СТРОГО JSON: {"questions": [{"topic": "тема", "question": "вопрос", "modelAnswer": "ответ 3-8 предложений"}]}',
          `${context}\nНужно новых вопросов: ${need}\nУже заданы:\n${result.map((q) => '- ' + q.question).join('\n')}`,
          notes
        );
        for (const item of map.questions || []) {
          if (!item || result.length >= questionCount) continue;
          const text = String(item.question || '').trim();
          if (!text || seen.has(text.toLowerCase())) continue;
          seen.add(text.toLowerCase());
          result.push({
            id: `q${result.length + 1}`,
            topic: item.topic || 'Общее',
            question: text,
            modelAnswer: item.modelAnswer || '',
            userAnswer: '', lastScore: null, aiFeedback: '', box: 0, due: '', learnedOn: '',
          });
        }
        keep('generated', result);
      }
      if (!result.length) throw new Error('ИИ не смог составить вопросы по конспектам.');
      questions = result;
    } else {
      let list = Array.isArray(workDraft.list) ? [...workDraft.list] : parseQuestionsList(questionsText);
      if (!Array.isArray(workDraft.list) && questionFiles.length) {
        onStatus('Читаю ваши вопросы из файла...');
        const map = await retrying(
          'Выпиши ВСЕ экзаменационные вопросы из приложенного файла дословно, по порядку. Верни СТРОГО JSON: {"questions": ["вопрос 1", "вопрос 2"]}',
          'Файл с вопросами приложен.',
          questionFiles
        );
        for (const q of map.questions || []) {
          const s = String(q || '').trim();
          if (s) list.push(s);
        }
      }
      if (!list.length) throw new Error('Не нашёл ни одного вопроса.');
      keep('list', list);

      const answers = { ...(workDraft.answers || {}) };
      const askBatch = async (numbers) => {
        const map = await retrying(
          'Ты готовишь студента к экзамену. На каждый вопрос дай понятный эталонный ответ (3-8 предложений) по конспектам. ' +
            'Если в конспектах ответа нет, ответь из общих знаний и поставь "fromNotes": false. ' +
            'Верни СТРОГО JSON: {"answers": [{"n": 1, "topic": "тема", "modelAnswer": "ответ", "fromNotes": true}]}',
          `${context}\nВопросы:\n${numbers.map((n) => `${n}. ${list[n - 1]}`).join('\n')}`,
          notes
        );
        for (const item of map.answers || []) {
          const n = parseInt(item?.n, 10);
          if (numbers.includes(n)) answers[String(n)] = item;
        }
      };

      const all = list.map((_, i) => i + 1);
      for (let start = 0; start < all.length; start += 8) {
        const end = Math.min(start + 8, all.length);
        onStatus(`Готовлю ответы: ${end} из ${all.length}...`);
        const numbers = all.slice(start, end).filter((n) => !answers[String(n)]);
        if (!numbers.length) continue;
        await askBatch(numbers);
        const missed = numbers.filter((n) => !answers[String(n)]);
        if (missed.length) await askBatch(missed);
        keep('answers', answers);
      }

      questions = all.map((n) => {
        const ans = answers[String(n)];
        return {
          id: `q${n}`,
          topic: ans?.topic || 'Общее',
          question: list[n - 1],
          modelAnswer: !ans
            ? 'ИИ не дал ответ на этот вопрос. Спросите репетитора.'
            : `${ans.modelAnswer || ''}${ans.fromNotes === false ? '\n\n⚠️ В конспектах этого нет: ответ из общих знаний, проверьте.' : ''}`,
          userAnswer: '', lastScore: null, aiFeedback: '', box: 0, due: '', learnedOn: '',
        };
      });
    }

    onStatus('Строю уроки от простого к сложному...');
    let lessonsJson = {};
    let warning = null;
    try {
      lessonsJson = await retrying(
        `Ты готовишь студента к экзамену по его конспектам. Построй уроки, которые покрывают темы всех вопросов.\n${difficultyRules}\nВерни СТРОГО JSON без markdown-обёрток:\n{"title": "Короткое название", "summary": "Краткий конспект главного (Markdown)", "units": [{"title": "Название раздела", "description": "О чём", "colorHex": "#58CC02", "lessons": [{"title": "Урок", "subtitle": "Тема", "type": "theory|practice|defense", "xpReward": 25, "exercises": [{"id": "e1", "type": "theoryCard|multipleChoice|trueFalse|fillBlank|matchingPairs|openAnswer", "prompt": "...", "theoryBody": "...", "options": ["а", "б", "в"], "correctIndex": 0, "correctBool": true, "wordBank": [], "correctTokens": [], "pairs": {}, "rubricKeywords": [], "explanation": "..."}]}]}]}`,
        `${context}\nВопросы экзамена:\n${questions.map((q) => '- ' + q.question).join('\n')}`,
        notes
      );
    } catch (e) {
      warning = `Вопросы готовы, но уроки построить не удалось: ${e.message}`;
    }

    const id = workDraft.id || ('exam_' + Math.random().toString(36).slice(2, 10));
    keep('id', id);
    const excerpt = [notesText?.trim(), ...notes.map((n) => n.extractedText)].filter(Boolean).join('\n');

    return {
      warning,
      course: {
        id,
        title: lessonsJson.title || `Экзамен: ${subject}`,
        subject,
        workType: window.LabLingoStore.EXAM_WORK_TYPE,
        university: '',
        description: `Вопросов к экзамену: ${questions.length}`,
        colorHex: '#FF9600',
        emoji: '🎓',
        createdAt: new Date().toISOString(),
        examDate: '',
        manualSummary: lessonsJson.summary || '',
        rawManualExcerpt: excerpt.slice(0, 6000),
        reportConclusion: '',
        isDemo: false,
        protocol: null,
        units: normalizeUnits(lessonsJson.units, id, '#FF9600'),
        labSteps: [],
        reportRequirements: [],
        defenseQuestions: questions,
      },
    };
  }

  // ===== Guided Lab Helper =====
  function decibelMeans(table) {
    if (!table || !table.headers) return '';
    const res = [];
    for (let col = 0; col < table.headers.length; col++) {
      if (!String(table.headers[col]).includes('дБ')) continue;
      const vals = [];
      for (const row of table.rows || []) {
        const v = parseFloat(String(row[col] ?? '').replace(',', '.'));
        if (!Number.isNaN(v)) vals.push(v);
      }
      if (!vals.length) continue;
      const energy = vals.reduce((sum, v) => sum + Math.pow(10, v / 10), 0);
      const mean = 10 * Math.log10(energy / vals.length);
      res.push(`${table.headers[col]}: ${mean.toFixed(1)} (по ${vals.length} точкам)`);
    }
    return res.join('; ');
  }

  function offlineLabGuide(step) {
    if (!step) {
      return {
        stages: [],
        result: 'Цель работы: [впиши: что изучали].\nПолучено: [впиши: главные результаты].\nВывод: [впиши: что это значит].',
      };
    }
    const parts = [`Задание: ${step.description}`];
    if (step.formula) parts.push(`Формула: ${step.formula}`);
    if (step.expectedHint) parts.push(`Ориентир: ${step.expectedHint}`);
    parts.push('Решение: [впиши: своё решение]');
    return { stages: [], result: parts.join('\n') };
  }

  async function buildLabGuide({ settings, course, step }) {
    const systemPrompt = `Ты помогаешь студенту выполнить один пункт лабораторной работы и при этом понять его.
Разбей пункт на 3-5 маленьких шагов, от простого к сложному. На каждом шаге: короткое объяснение простыми словами, один вопрос с 2-4 вариантами и фрагмент текста для отчёта.
В result дай ПОЛНЫЙ готовый текст пункта для отчёта: расчёты с подстановкой чисел, код целиком, диаграмму в Mermaid и т.п.
ВАЖНО: не выдумывай измерения, результаты запуска, скриншоты и личные данные. Всё, чего нет в материалах, пиши как [впиши: что именно].
Верни СТРОГО JSON:
{"stages": [{"explain": "...", "question": "...", "options": ["...", "..."], "correctIndex": 0, "why": "...", "fragment": "..."}], "result": "..."}`;

    const lines = [
      `Работа: ${course.title} (${course.subject})`,
      `Конспект методички: ${course.manualSummary || ''}`,
    ];
    if (course.rawManualExcerpt) lines.push(`Фрагмент методички:\n${course.rawManualExcerpt}`);
    if (course.protocol) {
      lines.push(`Протокол: ${JSON.stringify(course.protocol)}`);
      const means = decibelMeans(course.protocol);
      if (means) lines.push(`Средние по столбцам протокола, посчитаны программой (бери эти числа): ${means}`);
    }
    for (const s of course.labSteps || []) {
      if (s.id !== step?.id && s.userAnswer && s.userAnswer.trim()) {
        lines.push(`Уже сделано, шаг ${s.order}: ${s.userAnswer}`);
      }
    }
    if (!step) {
      lines.push('\nПункт: раздел «Выводы» отчёта по выполненным шагам. Не делай выводов из того, чего не было.');
    } else {
      lines.push(`\nПункт ${step.order}: ${step.title}`);
      lines.push(`Задание: ${step.description}`);
      lines.push(`Формула: ${step.formula || 'нет'}`);
      lines.push(`Ориентир: ${step.expectedHint || 'нет'}`);
    }

    const json = await completeJson({ settings, systemPrompt, userPrompt: lines.join('\n') });
    const stages = (json.stages || []).map((st) => ({
      explain: String(st?.explain || '').trim(),
      question: String(st?.question || '').trim(),
      options: Array.isArray(st?.options) ? st.options.map(String) : [],
      correctIndex: parseInt(st?.correctIndex, 10),
      why: String(st?.why || '').trim(),
      fragment: String(st?.fragment || '').trim(),
    }));
    let result = String(json.result || '').trim();
    if (!result) result = stages.map((s) => s.fragment).filter(Boolean).join('\n\n');
    if (!result) throw new Error('пустой ответ');
    return { stages, result };
  }

  async function parseProtocolAttachment({ settings, attachment, courseContext }) {
    const systemPrompt = `Ты распознаёшь студенческие лабораторные протоколы (включая рукописные таблицы, пометки, формулы и графики).
Верни СТРОГО JSON-объект без markdown:
{"title": "...", "headers": ["..."], "rows": [["..."]], "metadata": {}, "notes": "..."}`;
    const map = await completeJson({
      settings,
      systemPrompt,
      userPrompt: `Контекст лабораторной работы: ${courseContext}\nАккуратно распознай все числа из таблицы и рукописные пометки.`,
      attachments: [attachment],
    });
    return {
      title: map.title || 'Протокол измерений',
      headers: Array.isArray(map.headers) ? map.headers.map(String) : [],
      rows: Array.isArray(map.rows) ? map.rows.map((r) => (Array.isArray(r) ? r.map(String) : [])) : [],
      metadata: map.metadata && typeof map.metadata === 'object' ? map.metadata : {},
      notes: map.notes || '',
    };
  }

  async function evaluateLabStep({ settings, course, step, studentAnswer }) {
    const systemPrompt = `Ты — доброжелательный, но внимательный преподаватель и репетитор вуза.
Проверь выполнение шага лабораторной работы студентом на основе методички и протокола.
Верни СТРОГО JSON: {"passed": true или false, "feedback": "..."}`;
    const userPrompt = [
      `Работа: ${course.title} (${course.subject})`,
      `Конспект методички: ${course.manualSummary || ''}`,
      course.protocol ? `Протокол: ${JSON.stringify(course.protocol)}` : 'Протокол отсутствует',
      `Шаг №${step.order}: ${step.title}`,
      `Задание: ${step.description}`,
      `Формула: ${step.formula || 'нет'}`,
      `Ориентир: ${step.expectedHint || 'нет'}`,
      `\nОтвет студента:\n${studentAnswer}`,
    ].join('\n');
    const map = await completeJson({ settings, systemPrompt, userPrompt });
    return {
      passed: typeof map.passed === 'boolean' ? map.passed : true,
      feedback: map.feedback || 'Ответ проверен.',
    };
  }

  async function evaluateDefenseAnswer({ settings, course, question, studentAnswer }) {
    const systemPrompt = `Ты — преподаватель вуза, принимающий защиту лабораторной работы или экзамен.
Оцени ответ студента по шкале от 0 до 100 и дай короткий понятный комментарий (2-4 предложения).
Верни СТРОГО JSON: {"score": 85, "feedback": "..."}`;
    const userPrompt = [
      `Дисциплина: ${course.subject} — ${course.title}`,
      `Вопрос: ${question.question}`,
      `Эталонный ответ: ${question.modelAnswer}`,
      `Ответ студента: ${studentAnswer}`,
    ].join('\n');
    const map = await completeJson({ settings, systemPrompt, userPrompt });
    const score = Math.max(0, Math.min(100, Math.round(Number(map.score) || 70)));
    return { score, feedback: map.feedback || 'Хорошая попытка!' };
  }

  async function askTutor({ settings, course, history, question }) {
    const systemPrompt = [
      'Ты — ИИ-репетитор LabLingo. Помогай студенту понять тему и выполнить работу шаг за шагом.',
      'Контекст текущей работы:',
      `- Предмет: ${course.subject}`,
      `- Название: ${course.title}`,
      `- Конспект: ${course.manualSummary || ''}`,
      course.protocol ? `- Протокол: ${JSON.stringify(course.protocol)}` : '',
      course.rawManualExcerpt ? `- Фрагмент:\n${course.rawManualExcerpt.slice(0, 3500)}` : '',
      'Отвечай чётко, структурированно, с формулами и примерами на русском языке.',
    ].filter(Boolean).join('\n');

    const histText = (history || []).slice(-8).map((m) => `${m.isUser ? 'Студент' : 'Репетитор'}: ${m.text}`).join('\n');
    const userPrompt = histText ? `История диалога:\n${histText}\n\nНовый вопрос студента:\n${question}` : question;
    return callModel({ settings, systemPrompt, userPrompt });
  }

  async function generateConclusionDraft({ settings, course }) {
    const completedSteps = (course.labSteps || [])
      .map((s) => `Шаг ${s.order} (${s.title}): ${s.userAnswer || 'не заполнено'}`)
      .join('\n');
    const userPrompt = [
      `Напиши грамотный академический раздел «Выводы» для отчёта по работе «${course.title}» (${course.subject}).`,
      `Конспект методички: ${course.manualSummary || ''}`,
      course.protocol ? `Данные протокола: ${JSON.stringify(course.protocol.metadata || {})}` : '',
      `Выполненные шаги:\n${completedSteps}`,
      '\nФормат: 2-3 структурированных абзаца + маркированный список рекомендаций/итогов.',
    ].join('\n');
    return callModel({
      settings,
      systemPrompt: 'Ты помогаешь студенту оформить раздел «Выводы» для вузовского отчёта по ГОСТ.',
      userPrompt,
    });
  }

  async function readFileAsAttachment(file) {
    const mimeType = file.type || guessMime(file.name);
    const isPdf = mimeType === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = mimeType.startsWith('image/');
    const sizeMb = file.size / (1024 * 1024);

    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    const base64Data = btoa(binary);

    let extractedText = '';
    if (!isPdf && !isImage && (mimeType.startsWith('text/') || /\.(txt|md|cpp|h|py|json|csv)$/i.test(file.name))) {
      extractedText = new TextDecoder('utf-8').decode(bytes);
    } else if (isPdf) {
      extractedText = await tryExtractPdfText(arrayBuffer);
    }

    return { name: file.name, mimeType, isPdf, isImage, sizeMb, base64Data, extractedText };
  }

  function guessMime(name) {
    const lower = name.toLowerCase();
    if (lower.endsWith('.pdf')) return 'application/pdf';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.webp')) return 'image/webp';
    return 'text/plain';
  }

  async function tryExtractPdfText(arrayBuffer) {
    try {
      if (!window.pdfjsLib) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
          s.onload = resolve;
          s.onerror = reject;
          document.head.appendChild(s);
        });
        if (window.pdfjsLib) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc =
            'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        }
      }
      if (!window.pdfjsLib) return '';
      const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      let fullText = '';
      const maxPages = Math.min(pdf.numPages, 35);
      for (let i = 1; i <= maxPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        fullText += content.items.map((it) => it.str).join(' ') + '\n';
      }
      return fullText.trim();
    } catch {
      return '';
    }
  }

  return {
    completeJson,
    testConnection,
    generateCourseFromDocuments,
    buildExamCourse,
    buildLabGuide,
    offlineLabGuide,
    parseProtocolAttachment,
    evaluateLabStep,
    evaluateDefenseAnswer,
    askTutor,
    generateConclusionDraft,
    readFileAsAttachment,
  };
})();
