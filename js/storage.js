// LocalStorage persistence, Spaced Repetition integration, Exam Drafts, and Backups
window.LabLingoStore = (function () {
  const KEYS = {
    settings: 'lablingo_settings_v1',
    progress: 'lablingo_progress_v1',
    courses: 'lablingo_courses_v1',
    activeCourse: 'lablingo_active_course_v1',
    chats: 'lablingo_chats_v1',
    examDraft: 'lablingo_exam_draft_v1',
  };

  const EXAM_WORK_TYPE = 'Подготовка к экзамену';

  const DEFAULT_SETTINGS = {
    provider: 'gemini',
    apiKey: '',
    model: 'gemini-4-hydrogen',
    baseUrl: 'https://api.openai.com/v1',
    studentName: 'Ловзин Д.Д.',
    studentGroup: '2533',
    isDarkMode: false,
  };

  const DEFAULT_PROGRESS = {
    xp: 120,
    streakDays: 1,
    lastActiveDate: '',
    hearts: 5,
    maxHearts: 5,
    completedLessonIds: [],
  };

  let state = {
    settings: { ...DEFAULT_SETTINGS },
    progress: { ...DEFAULT_PROGRESS },
    courses: [],
    activeCourseId: '',
    chats: {},
  };

  const listeners = new Set();

  function todayKey() {
    return window.LabLingoStudy.dateKey(new Date());
  }

  function safeParse(raw, fallback) {
    try {
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveAll() {
    localStorage.setItem(KEYS.settings, JSON.stringify(state.settings));
    localStorage.setItem(KEYS.progress, JSON.stringify(state.progress));
    localStorage.setItem(KEYS.courses, JSON.stringify(state.courses));
    localStorage.setItem(KEYS.activeCourse, state.activeCourseId);
    localStorage.setItem(KEYS.chats, JSON.stringify(state.chats));
  }

  function notify() {
    document.body.classList.toggle('dark', !!state.settings.isDarkMode);
    listeners.forEach((fn) => fn(state));
  }

  // Upgrade older saved demo courses to include teaching-first Basics & Theory while keeping progress
  function upgradeDemoCoursesIfNeeded(courses) {
    const freshDemos = window.LabLingoDemo.buildDemoCourses();
    const byId = new Map(freshDemos.map((c) => [c.id, c]));
    return courses.map((c) => {
      if (!c.isDemo || !byId.has(c.id)) return c;
      const fresh = byId.get(c.id);
      const hasBasics = (c.units || []).some((u) => u.id.endsWith('_u0'));
      if (hasBasics) return c;
      return { ...c, units: fresh.units };
    });
  }

  function init() {
    const savedSettings = safeParse(localStorage.getItem(KEYS.settings), null);
    state.settings = { ...DEFAULT_SETTINGS, ...(savedSettings || {}) };

    const savedProgress = safeParse(localStorage.getItem(KEYS.progress), null);
    state.progress = {
      ...DEFAULT_PROGRESS,
      ...(savedProgress || {}),
      completedLessonIds: Array.isArray(savedProgress?.completedLessonIds)
        ? savedProgress.completedLessonIds
        : [],
    };

    const savedCourses = safeParse(localStorage.getItem(KEYS.courses), null);
    if (!Array.isArray(savedCourses) || savedCourses.length === 0) {
      state.courses = window.LabLingoDemo.buildDemoCourses();
    } else {
      state.courses = upgradeDemoCoursesIfNeeded(savedCourses);
    }

    const savedActive = localStorage.getItem(KEYS.activeCourse);
    if (savedActive && state.courses.some((c) => c.id === savedActive)) {
      state.activeCourseId = savedActive;
    } else if (state.courses.length > 0) {
      state.activeCourseId = state.courses[0].id;
    }

    state.chats = safeParse(localStorage.getItem(KEYS.chats), {}) || {};

    updateStreakIfNeeded();
    saveAll();
    document.body.classList.toggle('dark', !!state.settings.isDarkMode);
  }

  function updateStreakIfNeeded() {
    const today = todayKey();
    if (!state.progress.lastActiveDate) {
      state.progress.lastActiveDate = today;
      state.progress.streakDays = 1;
      return;
    }
    if (state.progress.lastActiveDate !== today) {
      const last = new Date(state.progress.lastActiveDate + 'T00:00:00');
      const now = new Date(today + 'T00:00:00');
      const diffDays = Math.round((now - last) / 86400000);
      if (diffDays === 1) {
        state.progress.streakDays += 1;
        state.progress.lastActiveDate = today;
        state.progress.hearts = state.progress.maxHearts;
      } else if (diffDays > 1) {
        state.progress.streakDays = 1;
        state.progress.lastActiveDate = today;
        state.progress.hearts = state.progress.maxHearts;
      }
    }
  }

  function isExam(course) {
    return course?.workType === EXAM_WORK_TYPE;
  }

  function getState() { return state; }

  function getActiveCourse() {
    if (!state.courses.length) return null;
    return state.courses.find((c) => c.id === state.activeCourseId) || state.courses[0];
  }

  function hasApiKey() {
    return (state.settings.apiKey || '').trim().length > 0;
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function selectCourse(courseId) {
    state.activeCourseId = courseId;
    saveAll();
    notify();
  }

  function addCourse(course) {
    const existingIdx = state.courses.findIndex((c) => c.id === course.id);
    if (existingIdx !== -1) {
      // Preserve question progress on retry
      const old = state.courses[existingIdx];
      const oldById = new Map((old.defenseQuestions || []).map((q) => [q.id, q]));
      if (Array.isArray(course.defenseQuestions)) {
        course.defenseQuestions = course.defenseQuestions.map((q) => {
          const prev = oldById.get(q.id);
          return prev ? { ...q, userAnswer: prev.userAnswer, lastScore: prev.lastScore, aiFeedback: prev.aiFeedback, box: prev.box, due: prev.due, learnedOn: prev.learnedOn } : q;
        });
      }
      state.courses[existingIdx] = course;
    } else {
      state.courses = [course, ...state.courses];
    }
    state.activeCourseId = course.id;
    saveAll();
    notify();
  }

  function deleteCourse(courseId) {
    state.courses = state.courses.filter((c) => c.id !== courseId);
    if (state.courses.length === 0) {
      state.courses = window.LabLingoDemo.buildDemoCourses();
    }
    if (!state.courses.some((c) => c.id === state.activeCourseId)) {
      state.activeCourseId = state.courses[0].id;
    }
    saveAll();
    notify();
  }

  function updateSettings(patch) {
    state.settings = { ...state.settings, ...patch };
    saveAll();
    notify();
  }

  function completeLesson(lessonId, earnedXp) {
    const ids = state.progress.completedLessonIds;
    const isFirst = !ids.includes(lessonId);
    if (isFirst) ids.push(lessonId);
    state.progress.xp += isFirst ? earnedXp : Math.floor(earnedXp / 2);
    state.progress.lastActiveDate = todayKey();
    saveAll();
    notify();
  }

  function loseHeart() {
    if (state.progress.hearts > 0) {
      state.progress.hearts -= 1;
      saveAll();
      notify();
    }
  }

  function refillHearts() {
    state.progress.hearts = state.progress.maxHearts;
    saveAll();
    notify();
  }

  function updateCourse(courseId, mutator) {
    const idx = state.courses.findIndex((c) => c.id === courseId);
    if (idx === -1) return;
    mutator(state.courses[idx]);
    saveAll();
    notify();
  }

  function setExamDate(courseId, dateStr) {
    updateCourse(courseId, (c) => { c.examDate = dateStr; });
  }

  function updateProtocol(courseId, protocol) {
    updateCourse(courseId, (c) => { c.protocol = protocol; });
  }

  function updateLabStep(courseId, stepId, patch) {
    let newlyCompleted = false;
    updateCourse(courseId, (c) => {
      const step = (c.labSteps || []).find((s) => s.id === stepId);
      if (!step) return;
      if (patch.isCompleted === true && !step.isCompleted) newlyCompleted = true;
      Object.assign(step, patch);
    });
    if (newlyCompleted) {
      state.progress.xp += 30;
      saveAll();
      notify();
    }
  }

  function toggleReportRequirement(courseId, reqId) {
    updateCourse(courseId, (c) => {
      const req = (c.reportRequirements || []).find((r) => r.id === reqId);
      if (req) req.isChecked = !req.isChecked;
    });
  }

  function updateReportConclusion(courseId, conclusion) {
    const c = state.courses.find((x) => x.id === courseId);
    if (!c) return;
    c.reportConclusion = conclusion;
    saveAll();
  }

  function updateDefenseQuestion(courseId, qId, patch) {
    updateCourse(courseId, (c) => {
      const idx = (c.defenseQuestions || []).findIndex((x) => x.id === qId);
      if (idx === -1) return;
      let q = c.defenseQuestions[idx];
      if (typeof patch.lastScore === 'number') {
        q = window.LabLingoStudy.answered(q, patch.lastScore, new Date());
      }
      c.defenseQuestions[idx] = { ...q, ...patch, box: q.box, due: q.due, learnedOn: q.learnedOn };
    });
    if (typeof patch.lastScore === 'number' && patch.lastScore >= 60) {
      state.progress.xp += 20;
      saveAll();
      notify();
    }
  }

  function getChat(courseId) {
    if (!state.chats[courseId]) state.chats[courseId] = [];
    return state.chats[courseId];
  }

  function appendChat(courseId, msg) {
    if (!state.chats[courseId]) state.chats[courseId] = [];
    state.chats[courseId].push(msg);
    saveAll();
    notify();
  }

  function saveExamDraft(draft) {
    if (!draft) localStorage.removeItem(KEYS.examDraft);
    else localStorage.setItem(KEYS.examDraft, JSON.stringify(draft));
  }

  function loadExamDraft() {
    return safeParse(localStorage.getItem(KEYS.examDraft), null);
  }

  // Backup export (never includes API key) & safe merge restore
  function exportBackup() {
    const payload = JSON.stringify({
      app: 'lablingo',
      version: 1,
      courses: state.courses,
      progress: state.progress,
    }, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lablingo-backup-${todayKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function restoreBackup(text) {
    const json = JSON.parse(text);
    if (!json || typeof json !== 'object' || json.app !== 'lablingo' || !Array.isArray(json.courses)) {
      throw new Error('это не резервная копия LabLingo');
    }
    const incoming = json.courses;
    const ids = new Set(incoming.map((c) => c.id));
    state.courses = [...incoming, ...state.courses.filter((c) => !ids.has(c.id))];
    const p = json.progress || {};
    state.progress = {
      ...state.progress,
      xp: Math.max(state.progress.xp, Number(p.xp) || 0),
      streakDays: Math.max(state.progress.streakDays, Number(p.streakDays) || 1),
      completedLessonIds: [...new Set([
        ...state.progress.completedLessonIds,
        ...(Array.isArray(p.completedLessonIds) ? p.completedLessonIds : []),
      ])],
    };
    if (!state.courses.some((c) => c.id === state.activeCourseId) && state.courses.length) {
      state.activeCourseId = state.courses[0].id;
    }
    saveAll();
    notify();
    return incoming.length;
  }

  function totalLessons(course) {
    return (course.units || []).reduce((sum, u) => sum + (u.lessons || []).length, 0);
  }

  function completedLessonsCount(course) {
    const done = new Set(state.progress.completedLessonIds);
    let count = 0;
    for (const u of course.units || []) {
      for (const l of u.lessons || []) {
        if (done.has(l.id)) count++;
      }
    }
    return count;
  }

  function completedLabStepsCount(course) {
    return (course.labSteps || []).filter((s) => s.isCompleted).length;
  }

  return {
    EXAM_WORK_TYPE,
    init,
    isExam,
    getState,
    getActiveCourse,
    hasApiKey,
    subscribe,
    selectCourse,
    addCourse,
    deleteCourse,
    updateSettings,
    completeLesson,
    loseHeart,
    refillHearts,
    setExamDate,
    updateProtocol,
    updateLabStep,
    toggleReportRequirement,
    updateReportConclusion,
    updateDefenseQuestion,
    getChat,
    appendChat,
    saveExamDraft,
    loadExamDraft,
    exportBackup,
    restoreBackup,
    totalLessons,
    completedLessonsCount,
    completedLabStepsCount,
  };
})();
