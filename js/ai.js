// Multimodal AI service: Google Gemini Interactions API + OpenAI-compatible API
window.LabLingoAI = (function () {
  function ensureKey(settings) {
    if (!settings.apiKey || !settings.apiKey.trim()) {
      throw new Error(
        'API-ключ не указан. Откройте «Настройки API» и введите ключ Gemini или OpenAI-совместимого провайдера.'
      );
    }
  }

  function shortenError(body) {
    const s = String(body || '').replace(/\s+/g, ' ').trim();
    return s.length > 260 ? s.slice(0, 260) + '...' : s;
  }

  function extractJsonObject(raw) {
    let cleaned = String(raw || '').trim();
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```[a-zA-Z]*\s*/, '');
      if (cleaned.endsWith('```')) {
        cleaned = cleaned.slice(0, -3);
      }
      cleaned = cleaned.trim();
    }
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) {
      throw new Error('Нейросеть вернула ответ не в формате JSON. Попробуйте повторить генерацию.');
    }
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
    throw new Error('Ожидался JSON-объект от нейросети.');
  }

  function extractGeminiText(data) {
    if (typeof data.output_text === 'string' && data.output_text.trim()) {
      return data.output_text;
    }
    if (Array.isArray(data.steps)) {
      let buf = '';
      for (const step of data.steps) {
        if (step && step.type === 'model_output' && Array.isArray(step.content)) {
          for (const item of step.content) {
            if (item && item.type === 'text' && item.text) {
              buf += item.text;
            }
          }
        }
      }
      if (buf.trim()) return buf;
    }
    if (Array.isArray(data.outputs)) {
      for (let i = data.outputs.length - 1; i >= 0; i--) {
        if (data.outputs[i] && data.outputs[i].text) {
          return String(data.outputs[i].text);
        }
      }
    }
    throw new Error('Модель вернула пустой ответ. Попробуйте ещё раз.');
  }

  async function callGeminiInteractions({ settings, systemPrompt, userPrompt, attachments = [], expectJson = false }) {
    const url = 'https://generativelanguage.googleapis.com/v1beta/interactions';
    const inputParts = [];
    let extraText = '';

    for (const att of attachments) {
      if (att.isPdf && att.sizeMb <= 14.0) {
        inputParts.push({
          type: 'document',
          data: att.base64Data,
          mime_type: 'application/pdf',
        });
      } else if (att.isImage && att.sizeMb <= 14.0) {
        inputParts.push({
          type: 'image',
          data: att.base64Data,
          mime_type: att.mimeType,
        });
      } else if (att.extractedText) {
        extraText += `\n=== Файл ${att.name} ===\n` + att.extractedText.slice(0, 35000) + '\n';
      }
    }

    const finalPrompt = extraText ? `${userPrompt}\n${extraText}` : userPrompt;
    inputParts.push({ type: 'text', text: finalPrompt });

    const body = {
      model: (settings.model || '').trim() || 'gemini-4-hydrogen',
      system_instruction: systemPrompt,
      input: inputParts,
      store: false,
    };

    if (expectJson) {
      body.response_format = {
        type: 'text',
        mime_type: 'application/json',
      };
    }

    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': settings.apiKey.trim(),
        'Api-Revision': '2026-05-20',
      },
      body: JSON.stringify(body),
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
        {
          role: 'user',
          content: contentParts.length === 1 ? textPrompt : contentParts,
        },
      ],
      temperature: 0.3,
    };

    if (expectJson) {
      body.response_format = { type: 'json_object' };
    }

    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey.trim()}`,
      },
      body: JSON.stringify(body),
    });

    const text = await resp.text();
    if (!resp.ok) {
      throw new Error(`Ошибка API (${resp.status}): ${shortenError(text)}`);
    }
    const data = JSON.parse(text);
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content === 'string' && content.trim()) {
      return content;
    }
    throw new Error('Не удалось прочитать ответ от OpenAI-совместимого API.');
  }

  async function callModel(opts) {
    ensureKey(opts.settings);
    if (opts.settings.provider === 'gemini') {
      return callGeminiInteractions(opts);
    }
    return callOpenAiCompatible(opts);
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
    if (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.trim())) {
      return c.trim();
    }
    return '#58CC02';
  }

  async function generateCourseFromDocuments({
    settings,
    subject,
    workType,
    manualTextNote,
    protocolTextNote,
    manualFile,
    protocolFile,
  }) {
    const systemPrompt = `Ты — методист университета и разработчик интерактивных курсов в стиле Duolingo (приложение LabLingo).
Твоя задача: проанализировать загруженную студентом методичку и протокол (включая рукописные таблицы на фото!) и вернуть СТРОГО валидный JSON без markdown-обёрток.

Требования к JSON:
1. Создай 3-4 раздела (units) в логическом порядке:
   - Раздел 1: Теоретический минимум (карточки theoryCard + квизы multipleChoice, trueFalse, matchingPairs, fillBlank)
   - Раздел 2: Формулы, методы или архитектура (fillBlank, matchingPairs, numericCalculation)
   - Раздел 3: Практика и выполнение работы по протоколу (numericCalculation / openAnswer с привязкой к данным студента)
   - Раздел 4: Подготовка к защите и оформление отчёта
2. В каждом разделе 2-3 урока (lessons). В каждом уроке 3-5 коротких интерактивных упражнений.
3. Извлеки ВСЕ данные протокола в объект protocol (headers, rows, metadata: вариант, R, студент, группа и т.д.). Если протокол не приложен — создай шаблон таблицы из методички.
4. Создай 4-6 конкретных пошаговых заданий выполнения работы (labSteps) с формулами и подсказками.
5. Извлеки чек-лист требований к отчёту из методички (reportRequirements).
6. Извлеки 6-10 контрольных вопросов для защиты (defenseQuestions) с эталонными краткими ответами.
7. Все тексты — на русском языке, точно по методичке и данным протокола.

Схема JSON:
{
  "title": "Краткое название работы",
  "subject": "Предмет",
  "workType": "Лабораторная работа",
  "university": "Вуз (если указан в методичке)",
  "description": "1-2 предложения о цели работы",
  "emoji": "🧪",
  "colorHex": "#58CC02",
  "manualSummary": "Краткий конспект ключевых формул, понятий и требований методички (Markdown)",
  "protocol": {
    "title": "Название таблицы протокола",
    "headers": ["Столбец 1", "Столбец 2"],
    "rows": [["1", "58"]],
    "metadata": {"Вариант": "2", "R": "2 м"},
    "notes": "Заметки и пометки из протокола"
  },
  "units": [
    {
      "id": "u1",
      "title": "Раздел 1. Название",
      "description": "Краткое описание",
      "colorHex": "#58CC02",
      "lessons": [
        {
          "id": "l1",
          "title": "Урок 1",
          "subtitle": "Подзаголовок",
          "type": "theory|practice|labStep|defense",
          "xpReward": 25,
          "exercises": [
            {
              "id": "e1",
              "type": "theoryCard|multipleChoice|trueFalse|fillBlank|numericCalculation|matchingPairs|openAnswer",
              "prompt": "Вопрос или заголовок карточки",
              "theoryBody": "Текст теории (для theoryCard)",
              "formula": "Опциональная формула",
              "options": ["Вариант 1", "Вариант 2", "Вариант 3", "Вариант 4"],
              "correctIndex": 0,
              "correctBool": true,
              "wordBank": ["токен1", "токен2", "лишний"],
              "correctTokens": ["токен1", "токен2"],
              "expectedNumber": 69.8,
              "tolerance": 0.6,
              "unit": "дБ",
              "pairs": {"Термин": "Определение"},
              "rubricKeywords": ["ключевое слово"],
              "hint": "Подсказка",
              "explanation": "Пояснение правильного ответа"
            }
          ]
        }
      ]
    }
  ],
  "labSteps": [
    {
      "id": "s1",
      "order": 1,
      "title": "Шаг 1",
      "description": "Что нужно сделать",
      "formula": "Формула если есть",
      "expectedHint": "Как проверить себя / пример результата",
      "stepType": "calculation|code|diagram|text"
    }
  ],
  "reportRequirements": [
    {"id": "r1", "title": "Пункт требования", "details": "Уточнение из методички"}
  ],
  "defenseQuestions": [
    {"id": "dq1", "topic": "Тема", "question": "Вопрос", "modelAnswer": "Эталонный ответ"}
  ]
}`;

    let userPrompt = `Предмет: ${subject}\nТип работы: ${workType}\nСтудент: ${settings.studentName}, группа ${settings.studentGroup}`;
    if (manualTextNote && manualTextNote.trim()) {
      userPrompt += `\n\nКомментарий / текст методички:\n${manualTextNote.trim()}`;
    }
    if (protocolTextNote && protocolTextNote.trim()) {
      userPrompt += `\n\nКомментарий / данные протокола:\n${protocolTextNote.trim()}`;
    }
    userPrompt += '\n\nПроанализируй приложенные файлы (методичку и протокол) и верни СТРОГО один JSON-объект по схеме.';

    const attachments = [];
    if (manualFile) attachments.push(manualFile);
    if (protocolFile) attachments.push(protocolFile);

    const raw = await callModel({
      settings,
      systemPrompt,
      userPrompt,
      attachments,
      expectJson: true,
    });

    const map = extractJsonObject(raw);
    const id = 'course_' + Math.random().toString(36).slice(2, 10);
    const excerpt = manualFile?.extractedText
      ? manualFile.extractedText.slice(0, 6000)
      : (manualTextNote || '');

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
      manualSummary: map.manualSummary || '',
      rawManualExcerpt: excerpt,
      reportConclusion: '',
      isDemo: false,
      protocol: map.protocol || null,
      units: (map.units || []).map((u, ui) => ({
        id: u.id || `${id}_u${ui + 1}`,
        title: u.title || `Раздел ${ui + 1}`,
        description: u.description || '',
        colorHex: normalizeColor(u.colorHex || map.colorHex),
        lessons: (u.lessons || []).map((l, li) => ({
          id: `${id}_${l.id || `u${ui}_l${li}`}`,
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
      })),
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
      })),
    };
  }

  async function parseProtocolAttachment({ settings, attachment, courseContext }) {
    const systemPrompt = `Ты распознаёшь студенческие лабораторные протоколы (включая рукописные таблицы, пометки, формулы и графики).
Верни СТРОГО JSON-объект без markdown:
{
  "title": "Название таблицы протокола",
  "headers": ["Столбец 1", "Столбец 2"],
  "rows": [["значение", "значение"]],
  "metadata": {"Студент": "...", "Группа": "...", "Вариант": "...", "R": "..."},
  "notes": "Все формулы, пометки и графики со страницы"
}`;
    const raw = await callModel({
      settings,
      systemPrompt,
      userPrompt: `Контекст лабораторной работы: ${courseContext}\nАккуратно распознай все числа из таблицы и рукописные пометки.`,
      attachments: [attachment],
      expectJson: true,
    });
    const map = extractJsonObject(raw);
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
Верни СТРОГО JSON:
{
  "passed": true или false,
  "feedback": "Краткая конструктивная обратная связь: что верно, где ошибка (если есть) и как исправить"
}`;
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

    const raw = await callModel({ settings, systemPrompt, userPrompt, expectJson: true });
    const map = extractJsonObject(raw);
    return {
      passed: typeof map.passed === 'boolean' ? map.passed : true,
      feedback: map.feedback || 'Ответ проверен.',
    };
  }

  async function evaluateDefenseAnswer({ settings, course, question, studentAnswer }) {
    const systemPrompt = `Ты — преподаватель вуза, принимающий защиту лабораторной работы.
Оцени ответ студента по шкале от 0 до 100 и дай короткий понятный комментарий (2-4 предложения), указав, что хорошо и что стоит дополнить на защите.
Верни СТРОГО JSON:
{"score": 85, "feedback": "..."}`;
    const userPrompt = [
      `Дисциплина: ${course.subject} — ${course.title}`,
      `Вопрос: ${question.question}`,
      `Эталонный ответ по методичке: ${question.modelAnswer}`,
      `Ответ студента: ${studentAnswer}`,
    ].join('\n');

    const raw = await callModel({ settings, systemPrompt, userPrompt, expectJson: true });
    const map = extractJsonObject(raw);
    const score = Math.max(0, Math.min(100, Math.round(Number(map.score) || 70)));
    return { score, feedback: map.feedback || 'Хорошая попытка!' };
  }

  async function askTutor({ settings, course, history, question }) {
    const systemPrompt = [
      'Ты — ИИ-репетитор LabLingo. Помогай студенту понять тему и выполнить работу шаг за шагом (не просто выдавай сухой ответ, а объясняй, почему так).',
      'Контекст текущей работы:',
      `- Предмет: ${course.subject}`,
      `- Название: ${course.title}`,
      `- Конспект методички: ${course.manualSummary || ''}`,
      course.protocol ? `- Протокол: ${JSON.stringify(course.protocol)}` : '',
      course.rawManualExcerpt ? `- Фрагмент методички:\n${course.rawManualExcerpt.slice(0, 3500)}` : '',
      'Отвечай чётко, структурированно, с формулами и примерами на русском языке.',
    ].filter(Boolean).join('\n');

    const histText = (history || [])
      .slice(-8)
      .map((m) => `${m.isUser ? 'Студент' : 'Репетитор'}: ${m.text}`)
      .join('\n');

    const userPrompt = histText
      ? `История диалога:\n${histText}\n\nНовый вопрос студента:\n${question}`
      : question;

    return callModel({ settings, systemPrompt, userPrompt });
  }

  async function generateConclusionDraft({ settings, course }) {
    const completedSteps = (course.labSteps || [])
      .map((s) => `Шаг ${s.order} (${s.title}): ${s.userAnswer || 'не заполнено'}`)
      .join('\n');

    const userPrompt = [
      `Напиши грамотный академический раздел «Выводы» для отчёта по работе «${course.title}» (${course.subject}).`,
      'Опирайся на методичку и выполненные шаги студента:',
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

  // File reader helper with optional PDF text extraction via pdf.js CDN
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

    return {
      name: file.name,
      mimeType,
      isPdf,
      isImage,
      sizeMb,
      base64Data,
      extractedText,
    };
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
    testConnection,
    generateCourseFromDocuments,
    parseProtocolAttachment,
    evaluateLabStep,
    evaluateDefenseAnswer,
    askTutor,
    generateConclusionDraft,
    readFileAsAttachment,
  };
})();
