import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useId } from 'react';
import * as ThreeModule from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { CARDIO_ACTIVITIES, getCardioActivity, emptyCardio, estimateCardio, validCardio, summarizeCardio, displaySpeed } from './cardio.mjs';
import { buildWorkoutDraft } from './workout-prefill.mjs';
import { cardioGoal } from './cardio-goal.mjs';
import release from '../release.json';
import {
  Home,
  Dumbbell,
  BarChart3,
  Plus,
  Check,
  X,
  Settings,
  Bell,
  Download,
  Trash2,
  RotateCcw,
  Upload,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  Target,
  Minus,
  Pencil,
  HardDrive,
  User,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
} from 'recharts';

const makeCardioExercise = (activityId) => ({
  id: `cardio-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  type: 'cardio', activityId, name: getCardioActivity(activityId).name,
  muscle: null, sets: [], cardio: emptyCardio(),
});

// The website places the tracker in /app/ and the Android installer in /downloads/.
const websiteApkUrl = !Capacitor.isNativePlatform() && /\/app\/(?:index\.html)?$/.test(window.location.pathname)
  ? new URL(`../downloads/${release.apk}`, document.baseURI).href
  : null;

function ApkDownloadLink() {
  if (!websiteApkUrl) return null;
  return (
    <a href={websiteApkUrl} download={release.apk} className="inline-flex items-center gap-2 px-3 py-2 rounded-full bg-[#29233D] border border-[#AB98FF]/30 text-[#D4CAFF] text-[12px] font-semibold pointer-events-auto hover:bg-[#342b4b] transition-colors">
      <Download size={14} aria-hidden="true" /> Download {release.version}
    </a>
  );
}

// ============================================================================
// LOCAL STORAGE KEY (Stored Strictly On Device — No Login, No Cloud)
// ============================================================================
const STORAGE_KEY = 'sable_local_data_v1';
const MODEL_DB_NAME = 'sable_models_db_v1';
const MODEL_STORE_NAME = 'models';
const MODEL_RECORD_KEY = 'custom_mannequin';

// Bundled default GLB locations probed automatically when assets are deployed alongside the app.
// Also supports standalone previews that inject embedded model data via window.__SABLE_EMBEDDED_GLB__
// or a <script id="sable-default-glb"> element without pasting binary data into source code.
const BUNDLED_MODEL_PATHS = [
  './anatomical_figure.glb',
  './assets/anatomical_figure.glb',
  '/anatomical_figure.glb',
  '/assets/anatomical_figure.glb',
];

const isValidGLBBuffer = (buffer) => {
  if (!buffer || buffer.byteLength < 12) return false;
  const header = new Uint8Array(buffer, 0, 4);
  // Check 4-byte glTF binary magic header: 'glTF' (0x67 0x6C 0x54 0x46)
  return (
    header[0] === 0x67 &&
    header[1] === 0x6c &&
    header[2] === 0x54 &&
    header[3] === 0x46
  );
};

const decodeBase64ToArrayBuffer = (base64String) => {
  try {
    const cleaned = base64String
      .replace(/^data:[^;]+;base64,/, '')
      .replace(/\s+/g, '');
    const binary = window.atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  } catch (err) {
    console.error('Failed to decode embedded GLB base64 payload:', err);
    return null;
  }
};

const resolveBundledDefaultModel = async () => {
  return {
    url: new URL('./assets/anatomical_figure.glb', import.meta.url).href,
    name: 'Anatomical Figure'
  };
};

// ============================================================================
// ON-DEVICE INDEXEDDB STORAGE FOR CUSTOM 3D MODELS (.glb / .gltf)
// ============================================================================
const openModelDB = () =>
  new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = window.indexedDB.open(MODEL_DB_NAME, 1);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(MODEL_STORE_NAME)) {
        db.createObjectStore(MODEL_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const saveCustomModelToDB = async (name, arrayBuffer) => {
  try {
    const db = await openModelDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(MODEL_STORE_NAME, 'readwrite');
      tx.objectStore(MODEL_STORE_NAME).put(
        { name, buffer: arrayBuffer, savedAt: Date.now() },
        MODEL_RECORD_KEY
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch (err) {
    console.error('Failed to persist custom 3D model on device:', err);
    return false;
  }
};

const loadCustomModelFromDB = async () => {
  try {
    const db = await openModelDB();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(MODEL_STORE_NAME, 'readonly');
      const req = tx.objectStore(MODEL_STORE_NAME).get(MODEL_RECORD_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch (err) {
    console.error('Failed to read custom 3D model from device:', err);
    return null;
  }
};

const deleteCustomModelFromDB = async () => {
  try {
    const db = await openModelDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(MODEL_STORE_NAME, 'readwrite');
      tx.objectStore(MODEL_STORE_NAME).delete(MODEL_RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch (err) {
    console.error('Failed to remove custom 3D model from device:', err);
    return false;
  }
};

// ============================================================================
// DESIGN TOKENS & CONSTANTS (Sable Matte Dark Design System)
// ============================================================================
const COLORS = {
  bg: '#0E0F10',
  homeBg: '#0D0B14',
  surface: '#151718',
  card: '#1B1D1F',
  cardHigh: '#222528',
  text: '#ECEAE4',
  muted: '#8A8D8F',
  sage: '#AB98FF',
  sageContainer: '#29233D',
  sageText: '#D4CAFF',
  clay: '#C2A1E9',
  clayContainer: '#30243D',
  clayText: '#E2CFFF',
  slate: '#2C3033',
  error: '#C4746E',
};

const MS_PER_WEEK = 7 * 24 * 60 * 60 * 1000;

const MUSCLE_GROUPS = [
  'Chest',
  'Shoulders',
  'Biceps',
  'Triceps',
  'Forearms',
  'Abs',
  'Traps',
  'Lats',
  'Lower Back',
  'Glutes',
  'Quads',
  'Hamstrings',
  'Calves',
];

const WEEKLY_TARGETS = {
  Chest: 10,
  Shoulders: 10,
  Biceps: 8,
  Triceps: 8,
  Forearms: 4,
  Abs: 6,
  Traps: 6,
  Lats: 10,
  'Lower Back': 6,
  Glutes: 8,
  Quads: 10,
  Hamstrings: 8,
  Calves: 6,
};

// Muted matte color tokens per muscle group (no neon, strictly calm Sable tones)
const MUSCLE_BADGE_STYLES = {
  Chest: 'bg-[#2D2220] border-[#A87467]/35 text-[#D8B4AB]',
  Shoulders: 'bg-[#2D271C] border-[#B89B6A]/35 text-[#E0CFAF]',
  Biceps: 'bg-[#1E2A2A] border-[#6A9492]/35 text-[#AECBC9]',
  Triceps: 'bg-[#1F252E] border-[#6F86A0]/35 text-[#B4C6DA]',
  Forearms: 'bg-[#252627] border-[#8D9094]/35 text-[#C8CACD]',
  Abs: 'bg-[#29233D] border-[#AB98FF]/35 text-[#D4CAFF]',
  Traps: 'bg-[#2B241E] border-[#A68466]/35 text-[#D4BEAA]',
  Lats: 'bg-[#1E2A23] border-[#688B76]/35 text-[#B0CBB9]',
  'Lower Back': 'bg-[#2A2622] border-[#968779]/35 text-[#C9BEB4]',
  Glutes: 'bg-[#2B2226] border-[#9F7889]/35 text-[#D1B5C1]',
  Quads: 'bg-[#23232E] border-[#7F81A0]/35 text-[#BFC0D7]',
  Hamstrings: 'bg-[#2D251C] border-[#B8926A]/35 text-[#E2CBB2]',
  Calves: 'bg-[#212B27] border-[#749286]/35 text-[#B7CFC5]',
};

const FITNESS_GOALS = [
  { id: 'weight_loss', label: 'Weight Loss', note: 'Reduce body fat' },
  { id: 'muscle_gain', label: 'Muscle Gain', note: 'Build lean mass' },
  { id: 'recomposition', label: 'Body Recomposition', note: 'Lose fat & build muscle' },
  { id: 'strength', label: 'Strength', note: 'Increase lift numbers' },
  { id: 'fitness', label: 'General Fitness', note: 'Stay active & balanced' },
];

const getGoalLabel = (goalId) =>
  FITNESS_GOALS.find((g) => g.id === goalId)?.label || 'General Fitness';

function HeartMeter({ progress }) {
  const id = useId().replace(/:/g, '');
  const outline = 'M24 42 7.5 25.5C-3 14.7 10.5 2 20 10.5L24 14l4-3.5C37.5 2 51 14.7 40.5 25.5Z';
  const fillY = 44 - Math.max(0, Math.min(1, progress)) * 40;
  return <svg className="nyx-heart-meter" viewBox="0 0 48 48" aria-hidden="true">
    <defs>
      <clipPath id={`${id}-clip`}><path d={outline} /></clipPath>
      <linearGradient id={`${id}-fill`} x1="0" y1="1" x2="1" y2="0">
        <stop stopColor="#7760D3" /><stop offset="1" stopColor="#D3C6FF" />
      </linearGradient>
    </defs>
    <path d={outline} fill="#29233D" />
    <g clipPath={`url(#${id}-clip)`}>
      <rect x="0" y={fillY} width="48" height={48 - fillY} fill={`url(#${id}-fill)`} />
      {progress > 0 && <path d={`M0 ${fillY}H48`} stroke="#E2DAFF" strokeWidth="1" opacity="0.8" />}
    </g>
    <path d={outline} fill="none" stroke="#B6A4FF" strokeWidth="1.7" strokeLinejoin="round" />
  </svg>;
}

// ============================================================================
// DATE & TRAINING HELPERS
// ============================================================================
// Anchor weekly tracking directly to the first local launch date (starts at Week 1)
const getWeekInfo = (startedAtIso) => {
  const now = new Date();
  if (!startedAtIso) {
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return { weekNumber: 1, weekStart: todayStart };
  }
  const created = new Date(startedAtIso);
  if (Number.isNaN(created.getTime())) {
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return { weekNumber: 1, weekStart: todayStart };
  }
  const anchor = new Date(created.getFullYear(), created.getMonth(), created.getDate());
  const calendarDay = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const weekIndex = Math.floor(Math.max(0, calendarDay(now) - calendarDay(anchor)) / MS_PER_WEEK);
  const weekStart = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + weekIndex * 7);
  return {
    weekNumber: weekIndex + 1,
    weekStart,
  };
};

const formatShortDate = (iso) => {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
};

// Daily muscle heatmap
const DAILY_MUSCLE_COLORS = {
  neutral: '#A0A49F',
  green: '#42C77D',
  orange: '#F2AA3C',
  red: '#E34C48',
};

const getLocalDayKey = (value) => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const getMuscleStatus = (sets) => {
  const count = Math.max(0, Number(sets) || 0);
  if (count >= 3) return { level: 'red', color: DAILY_MUSCLE_COLORS.red };
  if (count >= 2) return { level: 'orange', color: DAILY_MUSCLE_COLORS.orange };
  if (count >= 1) return { level: 'green', color: DAILY_MUSCLE_COLORS.green };
  return { level: 'neutral', color: DAILY_MUSCLE_COLORS.neutral };
};

const getDailyMuscleSets = (sessions, draftExercises, dayKey, includeDraft) => {
  const counts = Object.fromEntries(MUSCLE_GROUPS.map((muscle) => [muscle, 0]));
  const addSet = (muscle, date) => {
    const key = String(muscle || '').trim().toLowerCase();
    const normalized = MUSCLE_GROUPS.find((group) => group.toLowerCase() === key) ||
      ({ back: 'Lats', lat: 'Lats', quad: 'Quads', hamstring: 'Hamstrings', calf: 'Calves',
        trap: 'Traps', glute: 'Glutes', abdominals: 'Abs', core: 'Abs', 'upper back': 'Lats' })[key];
    if (normalized && getLocalDayKey(date) === dayKey) {
      counts[normalized] += 1;
    }
  };
  (sessions || []).forEach((session) => {
    (session.exercises || []).forEach((exercise) => {
      (exercise.sets || []).forEach((set) => {
        if (set.completed !== false) addSet(exercise.muscle || inferMuscleFromExerciseName(exercise.name), set.completedAt || session.date);
      });
    });
  });
  if (includeDraft) {
    (draftExercises || []).forEach((exercise) => {
      (exercise.sets || []).forEach((set) => {
        if (set.completed) addSet(exercise.muscle || inferMuscleFromExerciseName(exercise.name), set.completedAt || dayKey);
      });
    });
  }
  return counts;
};

// Keep the most recent training day visible after midnight until new sets
// are logged. The date shown beside the legend identifies the displayed day.
const getFigureMuscleDay = (sessions, draft, today, includeDraft) => {
  const current = getDailyMuscleSets(sessions, draft, today, includeDraft);
  if (Object.values(current).some(Boolean)) return { day: today, counts: current };
  const days = new Set();
  (sessions || []).forEach((session) => (session.exercises || []).forEach((exercise) => {
    (exercise.sets || []).forEach((set) => {
      const day = getLocalDayKey(set.completedAt || session.date);
      if (set.completed !== false && day && day <= today) days.add(day);
    });
  }));
  for (const day of [...days].sort().reverse()) {
    const counts = getDailyMuscleSets(sessions, [], day, false);
    if (Object.values(counts).some(Boolean)) return { day, counts };
  }
  return { day: today, counts: current };
};

const matchMeshNameToMuscle = (name = '') => {
  const n = name.toLowerCase();
  if (n.includes('biceps_femoris') || n.includes('biceps femoris')) return 'Hamstrings';
  if (n.includes('pec') || n.includes('chest')) return 'Chest';
  if (n.includes('delt') || n.includes('shoulder')) return 'Shoulders';
  if (n.includes('bicep')) return 'Biceps';
  if (n.includes('tricep')) return 'Triceps';
  if (n.includes('forearm') || n.includes('brachio')) return 'Forearms';
  if (n.includes('abs') || n.includes('abdom') || n.includes('oblique') || n.includes('core')) return 'Abs';
  if (n.includes('trap')) return 'Traps';
  if (n.includes('lat') || n.includes('rhomb') || n.includes('upper_back') || n.includes('upperback')) return 'Lats';
  if (n.includes('erector') || n.includes('lower_back') || n.includes('lowerback') || n.includes('lumbar')) return 'Lower Back';
  if (n.includes('glut')) return 'Glutes';
  if (n.includes('quad') || n.includes('thigh') || n.includes('rectus_femoris') || n.includes('vastus')) return 'Quads';
  if (n.includes('ham') || n.includes('biceps_femoris')) return 'Hamstrings';
  if (n.includes('calf') || n.includes('calves') || n.includes('gastroc') || n.includes('soleus')) return 'Calves';
  return null;
};

// Map normalized anatomical coordinates (nx, ny, nz) + surface normal Z on a
// continuous standing A-pose figure mesh to a MUSCLE_GROUPS index (or -1 for base clay).
// Calibrated to a ~1.80m standing anatomical figure (+Y up, +Z front, X symmetric).

const classifyAnatomicalPoint = (nx, ny, nz, normalZ = 0) => {
  const x = Math.abs(nx);
  const front = nz > 0.008 || (nz >= -0.008 && normalZ >= 0);
  const group = (name) => MUSCLE_GROUPS.indexOf(name);
  // Upper trapezius sweeps from the sides of the neck to the clavicle.
  // Leave the throat and face neutral. The posterior traps continue below.
  const neckT = 0.888 - ny;
  if (ny >= 0.815 && ny <= 0.888 &&
      x >= 0.013 + 0.25 * neckT && x <= 0.040 + 1.25 * neckT &&
      ((front && ny >= 0.870 - 0.38 * x) || (!front && ny > 0.855))) {
    return group('Traps');
  }
  // Coordinates are normalized to the height of the bundled A-pose sculpt.
  if (ny > 0.855 || ny < 0.075) return -1;
  if (x > 0.24 && ny < 0.595) return -1;
  if (ny >= 0.765 && ny < 0.85 && x >= 0.107 && x < 0.17) return group('Shoulders');
  if (ny >= 0.59 && ny < 0.715 && x >= 0.183) return group('Forearms');
  if (ny >= 0.703 && ny < 0.79 && x >= 0.14) return group(front ? 'Biceps' : 'Triceps');
  if (front && ny >= 0.756 && ny < 0.84 && x < 0.12) return group('Chest');
  if (!front && ny >= 0.775 && ny < 0.855 && x < 0.115) return group('Traps');
  if (!front && ny >= 0.675 && ny < 0.79 && x >= 0.045 && x < 0.125) return group('Lats');
  if (!front && ny >= 0.585 && ny < 0.72 && x < 0.075) return group('Lower Back');
  if (front && ny >= 0.59 && ny < 0.756 && x < 0.105) return group('Abs');
  if (!front && ny >= 0.49 && ny < 0.595 && x < 0.12) return group('Glutes');
  if (ny >= 0.34 && ny < 0.54 && x < 0.125) {
    // Keep the groin neutral as the quadriceps narrow toward the hip.
    if (front && x < Math.max(0.012, (ny - 0.47) * 0.85)) return -1;
    return group(front ? 'Quads' : 'Hamstrings');
  }
  if (ny >= 0.075 && ny < 0.30 && x < 0.115) return group('Calves');
  return -1;
};

const applySableClayTexture = (material) => {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSablePosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSablePosition = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSablePosition;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float sableGrain = sin(dot(vSablePosition, vec3(503.0, 731.0, 419.0)))
          * sin(dot(vSablePosition, vec3(827.0, -367.0, 613.0)));
        float sableStone = sin(dot(vSablePosition, vec3(73.0, 91.0, -57.0)))
          * sin(dot(vSablePosition, vec3(119.0, -63.0, 83.0)));
        diffuseColor.rgb *= 1.0 + 0.018 * sableGrain + 0.012 * sableStone;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + 0.025 * sableGrain, 0.0, 1.0);`);
  };
  material.customProgramCacheKey = () => 'sable-clay-v1';
};

// Smooth the color transition at the boundaries of the continuous sculpt.
const softenSableColors = (geometry) => {
  const colors = geometry.getAttribute('color');
  const index = geometry.getIndex();
  if (!colors || !index) return;
  const count = colors.count, triangles = index.array;
  let cache = geometry.userData.sableBlend;
  if (!cache) {
    const counts = new Float32Array(count);
    for (let i = 0; i < triangles.length; i++) counts[triangles[i]] += 1;
    cache = geometry.userData.sableBlend = { counts, scratch: new Float32Array(count * 3) };
  }
  const arr = colors.array, tmp = cache.scratch;
  for (let pass = 0; pass < 3; pass++) {
    tmp.fill(0);
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i] * 3, b = triangles[i + 1] * 3, c = triangles[i + 2] * 3;
      for (let k = 0; k < 3; k++) {
        tmp[a+k] += arr[b+k] + arr[c+k];
        tmp[b+k] += arr[a+k] + arr[c+k];
        tmp[c+k] += arr[a+k] + arr[b+k];
      }
    }
    for (let i = 0; i < count; i++) {
      const n = cache.counts[i] * 2;
      if (!n) continue;
      for (let k = 0; k < 3; k++) arr[i*3+k] = arr[i*3+k] * 0.35 + tmp[i*3+k] / n * 0.65;
    }
  }
  colors.needsUpdate = true;
};


// Automatically infer target muscle group from a comprehensive library of exercises,
// variations, equipment pairings, and common gym abbreviations
const inferMuscleFromExerciseName = (rawName = '') => {
  const n = rawName
    .trim()
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[-_/]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\bdb\b/g, 'dumbbell')
    .replace(/\bbb\b/g, 'barbell')
    .replace(/\bkb\b/g, 'kettlebell')
    .replace(/\s+/g, ' ')
    .trim();
  if (!n) return null;

  // Ordered from most specific compound overrides to broad movement patterns
  const rules = [
    { muscle: 'Glutes', pattern: /\b(leg|glute)\s*kickbacks?\b|\blateral\s*leg\s*raises?\b/ },
    { muscle: 'Shoulders', pattern: /\b(back|rear)\s*fly(e|es)?\b|\b(rear|reverse)\s*pec\s*deck\b/ },
    { muscle: 'Lats', pattern: /^back(\s*(workout|day|exercise))?$/ },
    // 1. High-priority overrides preventing cross-group misclassifications
    { muscle: 'Quads', pattern: /(reverse\s*nordic|overhead\s*squat|overhead\s*lunge|landmine\s*squat|hack\s*(squat|machine|press))/ },
    { muscle: 'Chest', pattern: /(chest\s*dip|gironda\s*dip|dips?\s*chest|landmine\s*chest)/ },
    { muscle: 'Traps', pattern: /(shrugs?|overhead\s*shrug|farmer\s*shrug|trap\s*bar\s*shrug|kelso)/ },
    { muscle: 'Glutes', pattern: /(glute\s*kickback|donkey\s*kick|curtsy)/ },
    { muscle: 'Forearms', pattern: /(towel\s*pull|towel\s*hang|overhead\s*carry|farmer\s*walk|farmers?\s*walk|farmers?\s*carry|suitcase\s*carry)/ },
    { muscle: 'Abs', pattern: /(landmine\s*(twist|rotation|180)|ball\s*slam|slam\s*ball|med(icine)?\s*ball\s*(twist|slam)|ghd\s*sit[\s-]*up|butterfly\s*sit[\s-]*up)/ },

    // 2. Calves & Anterior Shin
    {
      muscle: 'Calves',
      pattern:
        /(calf|calves|gastroc|soleus|tibialis|\btib\s*raise|donkey\s*raise|toe\s*raise|heel\s*raise|calf\s*press|pogo\s*hop|jump\s*rope|skipping)/,
    },

    // 3. Abs, Obliques & Core Stability
    {
      muscle: 'Abs',
      pattern:
        /(\babs?\b|abdom|oblique|\bcore\b|crunch|sit[\s-]*ups?|situps?|leg\s*raise|leg\s*lift|knee\s*raise|garhammer|toes?\s*to\s*bar|\bt2b\b|knees?\s*to\s*elbows?|\bk2e\b|captains?\s*chair|\bl[\s-]*sits?\b|\bv[\s-]*ups?\b|jackknife|dragon\s*flag|human\s*flag|ab\s*wheel|ab\s*rollout|rollout|plank|russian\s*twist|cable\s*twist|cable\s*rotation|wood\s*chop|woodchop|cable\s*chop|pallof|side\s*bend|windshield\s*wiper|stir\s*the\s*pot|dead\s*bug|hollow\s*(hold|body|rock)|bicycle|mountain\s*climber|flutter\s*kick|scissor\s*kick|heel\s*touch|toe\s*touch|stomach\s*vacuum|\bvacuum\b|turkish\s*get[\s-]*up|\btgu\b|windmill|ab\s*mat|abmat|bear\s*crawl|copenhagen|torso\s*rotation|rotary\s*torso|ab\s*coaster|ab\s*machine|cable\s*core|hanging\s*(leg|knee|pike)|candlestick|six\s*pack|6\s*pack)/,
    },

    // 4. Forearms, Wrists & Grip
    {
      muscle: 'Forearms',
      pattern:
        /(forearm|wrist\s*curl|wrist\s*ext|wrist\s*roller|wrist\s*flexion|radial\s*deviation|ulnar\s*deviation|pronation|supination|reverse\s*(barbell\s*|bb\s*|ez\s*|cable\s*|db\s*|dumbbell\s*|grip\s*)?curl|zottman|finger\s*curl|plate\s*curl|plate\s*pinch|pinch\s*(grip|block)|hub\s*lift|fat\s*grip|waiter\s*carry|rack\s*carry|trap\s*bar\s*carry|loaded\s*carry|heavy\s*carry|hand\s*gripper|gripper|captains?\s*of\s*crush|grip\s*(train|squeeze)|dead\s*hang|active\s*hang|bar\s*hang|rice\s*bucket|hammer\s*lever|flexbar|forearm\s*roller)/,
    },

    // 5. Hamstrings (checked before Biceps & Lower Back)
    {
      muscle: 'Hamstrings',
      pattern:
        /(hamstring|\bhams?\b|biceps?\s*femoris|semitendinosus|semimembranosus|leg\s*curl|ham\s*curl|lying\s*curl|prone\s*curl|kneeling\s*leg\s*curl|single\s*leg\s*curl|nordic|slider\s*curl|swiss\s*ball\s*curl|stability\s*ball\s*curl|glute[\s-]*ham|\bghr\b|\bghd\b|\brdl\b|romanian|stiff[\s-]*leg|straight[\s-]*leg\s*deadlift|\bsldl\b|single[\s-]*leg\s*deadlift|b[\s-]*stance\s*(rdl|deadlift)|sumo\s*rdl|landmine\s*rdl|cable\s*rdl|trap\s*bar\s*rdl|razor\s*curl|harop\s*curl)/,
    },

    // 6. Glutes & Hip Abductors
    {
      muscle: 'Glutes',
      pattern:
        /(glute|gluteus|hip\s*thrust|b[\s-]*stance\s*hip|kas\s*(glute|bridge)|glute\s*bridge|hip\s*bridge|frog\s*pump|hip\s*abduct|abductor|seated\s*abduct|standing\s*abduct|cable\s*abduct|banded\s*abduct|clamshell|fire\s*hydrant|monster\s*walk|lateral\s*band\s*walk|crab\s*walk|\bbooty\b|hip\s*ext|cable\s*pull[\s-]*through|pull[\s-]*through|kettlebell\s*swing|\bkb\s*swing\b|russian\s*swing|american\s*swing|sumo\s*deadlift|sumo\s*pull|hip\s*hinge|hip\s*airplane|outer\s*thigh)/,
    },

    // 7. Quads, Lunges & Inner Thigh
    {
      muscle: 'Quads',
      pattern:
        /(\bquads?\b|quadriceps|vastus|rectus\s*femoris|squat|leg\s*press|leg\s*ext|knee\s*ext|lunge|split\s*squat|bulgarian|\bbss\b|step[\s-]*ups?|stepups?|step[\s-]*down|wall\s*sit|wall\s*ball|thruster|pistol|cossack|sissy|spanish\s*squat|pendulum|belt\s*squat|zercher|\bssb\b|safety\s*bar|box\s*squat|front\s*squat|back\s*squat|goblet|cyclist\s*squat|heel\s*elevated|anderson\s*squat|v[\s-]*squat|skater\s*squat|shrimp\s*squat|adductor|adduction|inner\s*thigh|sled\s*push|prowler|sled\s*drag|backward\s*sled|\bkot\b|\batg\b|peterson\s*step|poliquin\s*step|box\s*jump|broad\s*jump|vertical\s*jump|squat\s*jump|tuck\s*jump|burpee)/,
    },

    // 8. Lower Back & Spinal Erectors (checked before Traps & Triceps)
    {
      muscle: 'Lower Back',
      pattern:
        /(lower\s*back|low\s*back|lumbar|erector|spinal\s*erector|back\s*ext|45\s*deg(ree)?\s*back|hyperext|reverse\s*hyper|roman\s*chair\s*back|good\s*morning|jefferson\s*curl|superman|bird\s*dog|swimmer|locust|cobra\s*hold|snatch\s*grip\s*deadlift|conventional\s*deadlift|deficit\s*deadlift|pause\s*deadlift|trap\s*bar\s*deadlift|hex\s*bar\s*deadlift|reeves\s*deadlift|dead\s*lifts?|deadlifts?|atlas\s*stone|stone\s*load|tire\s*flip|sandbag\s*load)/,
    },

    // 9. Traps & Olympic Pulls (negative lookaheads protect "trap bar" & "snatch grip")
    {
      muscle: 'Traps',
      pattern:
        /(\btraps?\b(?!\s*bar)|trapezius|rack\s*pull|block\s*pull|silver\s*dollar|high\s*pull|clean\s*pull|snatch\s*pull|(power|hang|squat|muscle|split)?\s*cleans?\b|clean\s*(and|&)\s*jerk|power\s*snatch|hang\s*snatch|muscle\s*snatch|snatch(?!\s*grip))/,
    },

    // 10. Triceps (checked before Shoulders, Lats pullover, & Chest bench/press)
    {
      muscle: 'Triceps',
      pattern:
        /(tricep|\btris\b|push[\s-]*downs?|pushdowns?|press[\s-]*downs?|pressdowns?|rope\s*down|skull\s*crusher|skullcrusher|\bskull\b|french\s*press|\bjm\s*press|tate\s*press|california\s*press|close[\s-]*grip\s*(bb\s*|barbell\s*|db\s*|dumbbell\s*|smith\s*|machine\s*)?(bench|press|floor\s*press|push[\s-]*ups?)|narrow\s*grip\s*(bench|press)|\bcgbp\b|diamond\s*push|triangle\s*push|tricep\s*push|sph[yi]nx\s*push|tiger\s*bend|\bpjr\b|katana|overhead\s*(cable\s*|db\s*|dumbbell\s*|rope\s*|bar\s*|ez\s*|tricep\s*)?ext|lying\s*(tricep\s*|ez\s*|bar\s*|db\s*)?ext|seated\s*tricep|incline\s*tricep|decline\s*tricep|single\s*arm\s*tricep|rope\s*ext|cable\s*ext|rolling\s*tricep|tricep\s*ext|tricep\s*machine|kickback|bench\s*dip|tricep\s*dip|parallel\s*bar\s*dip|seated\s*dip|assisted\s*dip|weighted\s*dip|ring\s*dip|machine\s*dip|\bdips?\b|board\s*press|pin\s*press)/,
    },

    // 11. Shoulders (Anterior, Lateral & Rear Delts)
    {
      muscle: 'Shoulders',
      pattern:
        /(shoulder|\bdelts?\b|deltoid|front\s*delt|side\s*delt|rear\s*delt|posterior\s*delt|medial\s*delt|middle\s*delt|lateral\s*raise|lat\s*raise|side\s*raise|egyptian\s*raise|lean\s*away\s*raise|leaning\s*lateral|cable\s*lateral|db\s*lateral|dumbbell\s*lateral|machine\s*lateral|plate\s*raise|front\s*raise|\b(y|w|t|i|lu)[\s-]*raises?\b|\biyt\b|\bytw\b|\bywt\b|scaption|face\s*pulls?|reverse\s*(fly|flye|flyes|flies|pec|crossover)|bent\s*over\s*(fly|flye|flyes|flies)|rear\s*(fly|flye|flyes|flies)|upright\s*rows?|rear\s*delt\s*rows?|\bohp\b|overhead\s*press|military\s*press|arnold\s*press|bradford\s*press|\bz[\s-]*press|viking\s*press|klokov\s*press|cuban\s*(press|rotation)|savickas\s*press|strict\s*press|push\s*press|push\s*jerk|split\s*jerk|seated\s*(db|dumbbell|bb|barbell|shoulder|overhead)\s*press|standing\s*(db|dumbbell|bb|barbell|shoulder|overhead)\s*press|landmine\s*press|half\s*kneeling\s*press|single\s*arm\s*overhead|machine\s*shoulder|smith\s*(shoulder|overhead)|handstand|\bhspu\b|pike\s*(push|press)|elevated\s*pike|planche|back\s*lever|external\s*rotation|internal\s*rotation|rotator\s*cuff|empty\s*can|full\s*can|powell\s*raise|bus\s*driver|plate\s*halo|\bhalo\b|band\s*pull[\s-]*apart|pull[\s-]*apart|wall\s*slide|battle\s*rope|log\s*press|axle\s*press|waiter\s*press)/,
    },

    // 12. Biceps (checked before Lats for chin-ups & before Chest for incline curls)
    {
      muscle: 'Biceps',
      pattern:
        /(bicep|\bbis\b|preacher|scott\s*curl|hammer\s*curl|cross\s*body\s*(hammer|curl)|rope\s*hammer|concentration|spider\s*curl|bayesian|drag\s*curl|cheat\s*curl|strict\s*curl|waiter\s*curl|hercules\s*curl|crucifix\s*curl|incline\s*(db\s*|dumbbell\s*|cable\s*|hammer\s*)?curl|ez\s*(bar\s*)?curl|barbell\s*curl|\bbb\s*curl|db\s*curl|dumbbell\s*curl|cable\s*curl|behind\s*the\s*back\s*curl|high\s*cable\s*curl|alternat(ing|e)\s*curl|\balt\s*curl|machine\s*(bicep|curl)|bicep\s*machine|\b21s\b|no\s*money\s*curl|chin[\s-]*ups?|chinups?|commando\s*pull|banded\s*curl|\bcurls?\b)/,
    },

    // 13. Lats, Rhomboids & Mid/Upper Back
    {
      muscle: 'Lats',
      pattern:
        /(\blats?\b|latissimus|lat\s*pull|pull[\s-]*downs?|pulldowns?|mag\s*grip|pull[\s-]*ups?|pullups?|australian\s*pull|muscle[\s-]*ups?|muscleups?|scap(ular)?\s*pull|barbell\s*rows?|bent\s*over\s*rows?|pendlay|yates\s*rows?|seal\s*rows?|meadows|t[\s-]*bar|chest\s*supported|incline\s*rows?|helms\s*rows?|kroc\s*rows?|croc\s*rows?|batwing|\bdb\s*rows?|dumbbell\s*rows?|one\s*arm\s*rows?|single\s*arm\s*rows?|cable\s*rows?|seated\s*rows?|low\s*rows?|high\s*rows?|mid\s*rows?|iso[\s-]*lateral\s*rows?|machine\s*rows?|hammer\s*strength\s*rows?|inverted\s*rows?|bodyweight\s*rows?|ring\s*rows?|trx\s*rows?|renegade\s*rows?|gorilla\s*rows?|landmine\s*rows?|straight[\s-]*arm|lat\s*prayer|pull[\s-]*overs?|pullovers?|front\s*lever|skin\s*the\s*cat|rhomboid|teres|upper\s*back|mid(dle)?\s*back|back\s*machine|\brows?\b)/,
    },

    // 14. Chest (Pectorals & Presses)
    {
      muscle: 'Chest',
      pattern:
        /(chest|\bpecs?\b|pectoral|bench|(flat|incline|decline)\s*(db|dumbbell|bb|barbell|smith|machine|converging)?\s*press|(incline|decline)\s*(db|dumbbell|bb|barbell|smith|machine)|floor\s*press|spoto\s*press|larsen\s*press|guillotine\s*press|svend\s*press|hex\s*press|squeeze\s*press|crush\s*press|chest\s*press|converging\s*press|iso[\s-]*lateral\s*chest|hammer\s*strength\s*chest|cable\s*press|standing\s*cable\s*press|single\s*arm\s*cable\s*press|crossover|cable\s*cross|(high|low)\s*to\s*(low|high)\s*fly|mid\s*fly|\bfly(e|es)?\b|\bflies\b|butterfly|butterflies|pec\s*dec(k)?|pec\s*fly|push[\s-]*ups?|pushups?|archer\s*push|pseudo\s*planche|clap\s*push|plyo\s*push|wide\s*push|deficit\s*push|incline\s*push|decline\s*push|weighted\s*push|banded\s*push|ring\s*push|trx\s*push|scap(ular)?\s*push|around\s*the\s*world|serratus)/,
    },

    // 15. Final fallback for generic presses
    { muscle: 'Chest', pattern: /\bpress(es)?\b/ },
  ];

  for (const rule of rules) {
    if (rule.pattern.test(n)) return rule.muscle;
  }
  return null;
};

// Summaries count completed sets and compare actual weights or repetitions.
const roundWorkoutValue = (value) => Math.round(value * 10) / 10;
const workoutExerciseKey = (name) => String(name || '').trim().toLowerCase();
const completedWorkoutSets = (exercise) => (exercise.sets || []).filter((set) => set.completed !== false);
const getWorkoutMetrics = (exercises = []) => {
  const muscles = Object.fromEntries(MUSCLE_GROUPS.map((muscle) => [muscle, 0]));
  const byExercise = Object.create(null);
  let sets = 0, volume = 0;
  exercises.forEach((exercise) => {
    if (exercise.type === 'cardio') return;
    const done = completedWorkoutSets(exercise);
    const key = workoutExerciseKey(exercise.name);
    const item = byExercise[key] || { name: exercise.name, muscle: exercise.muscle, sets: 0, reps: 0, bestWeight: 0, volume: 0 };
    done.forEach((set) => {
      const rawWeight = Number(set.weight), rawReps = Number(set.reps);
      const weight = Number.isFinite(rawWeight) ? Math.max(0, rawWeight) : 0;
      const reps = Number.isFinite(rawReps) ? Math.max(0, rawReps) : 0;
      sets += 1;
      if (Object.prototype.hasOwnProperty.call(muscles, exercise.muscle)) muscles[exercise.muscle] += 1;
      const lifted = weight * reps;
      volume += lifted;
      item.volume += lifted;
      item.sets += 1; item.reps += reps; item.bestWeight = Math.max(item.bestWeight, weight);
    });
    if (done.length) byExercise[key] = item;
  });
  return { sets, volume: roundWorkoutValue(volume), muscles, byExercise };
};

const formatLifted = (value) => `${roundWorkoutValue(value).toLocaleString(undefined, { maximumFractionDigits: 1 })} kg`;

const findPreviousWorkout = (session, sessions) => {
  const time = new Date(session.date).getTime();
  return [...(sessions || [])].filter((other) =>
    other.id !== session.id && new Date(other.date).getTime() <= time &&
    (other.splitId && session.splitId ? other.splitId === session.splitId : other.splitName === session.splitName)
  ).sort((a, b) => new Date(b.date) - new Date(a.date))[0] || null;
};

const buildWorkoutRecap = (session, previous = null) => {
  const current = getWorkoutMetrics(session.exercises);
  const before = previous ? getWorkoutMetrics(previous.exercises) : null;
  const improvements = [];
  Object.entries(current.byExercise).forEach(([key, item]) => {
    const prior = before?.byExercise[key];
    if (!prior) return;
    const weightGain = roundWorkoutValue(item.bestWeight - prior.bestWeight);
    const repsGain = item.reps - prior.reps;
    if (weightGain > 0) improvements.push({ name: item.name, delta: weightGain, unit: 'kg' });
    else if (item.bestWeight === prior.bestWeight && repsGain > 0)
      improvements.push({ name: item.name, delta: repsGain, unit: 'reps' });
  });
  const start = new Date(session.startedAt).getTime();
  const end = new Date(session.endedAt || session.date).getTime();
  const durationSeconds = session.startedAt && Number.isFinite(start) && Number.isFinite(end) && end >= start
    ? Math.floor((end - start) / 1000) : null;
  return { version: 2, durationSeconds, sets: current.sets, muscles: current.muscles,
    improvements, previousDate: previous?.date || null };
};

const formatWorkoutDuration = (seconds) => {
  if (seconds === null || seconds === undefined) return '—';
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
};
const formatWorkoutDate = (date) => {
  const value = new Date(date);
  return Number.isNaN(value.getTime()) ? '' : value.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

const isReminderDue = (reminder, sessions, now = new Date()) => {
  if (!reminder?.enabled || !/^([01]\d|2[0-3]):[0-5]\d$/.test(reminder.time || '')) return false;
  const day = getLocalDayKey(now);
  if (reminder.lastNotifiedDay === day || (sessions || []).some((s) => getLocalDayKey(s.date) === day)) return false;
  const [hours, minutes] = reminder.time.split(':').map(Number);
  return now.getHours() * 60 + now.getMinutes() >= hours * 60 + minutes;
};

const showSableNotification = async (test = false) => {
  if (Capacitor.isNativePlatform()) {
    const permission = await LocalNotifications.checkPermissions();
    if (permission.display !== 'granted') return false;
    await LocalNotifications.schedule({ notifications: [{
      id: 802, title: 'NYX notifications', body: 'Your NYX reminders are ready.',
      schedule: { at: new Date(Date.now() + 1000) },
    }] });
    return true;
  }
  if (!window.isSecureContext || !('Notification' in window) || Notification.permission !== 'granted' ||
      !('serviceWorker' in navigator)) return false;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active) return false;
  await registration.showNotification(test ? 'NYX notifications' : 'Workout reminder', {
    body: test ? 'Your NYX reminders are ready.' : 'Your workout is ready when you are.',
    icon: new URL('icon-192.png', document.baseURI).href,
    tag: test ? 'sable-test' : 'sable-workout'
  });
  return true;
};

// ============================================================================
// CLEAN EMPTY INITIAL STATE & ON-DEVICE STORAGE HELPERS
// ============================================================================
const createInitialLocalData = () => ({
  startedAt: new Date().toISOString(),
  profile: null,
  splits: [],
  sessions: [],
  weightLogs: [],
  activeWorkout: null,
  customModelEnabled: false,
  reminder: { enabled: false, time: '', lastNotifiedDay: null },
});

const normalizeProfile = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const age = Number(raw.age);
  const height = Number(raw.height);
  const startingWeight = Number(raw.startingWeight ?? raw.weight);
  const goal = typeof raw.goal === 'string' ? raw.goal : '';
  const validGoal = FITNESS_GOALS.some((g) => g.id === goal);

  if (
    !name ||
    !Number.isFinite(age) ||
    age < 10 ||
    age > 120 ||
    !Number.isFinite(height) ||
    height < 80 ||
    height > 260 ||
    !Number.isFinite(startingWeight) ||
    startingWeight < 25 ||
    startingWeight > 400 ||
    !validGoal
  ) {
    return null;
  }

  return {
    name,
    age: Math.round(age),
    height: Math.round(height * 10) / 10,
    startingWeight: Math.round(startingWeight * 10) / 10,
    goal,
  };
};

const saveLocalData = (data) => {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch (err) {
    console.error('Failed to save data to device storage:', err);
    return false;
  }
};

const loadLocalData = () => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createInitialLocalData();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createInitialLocalData();
      saveLocalData(initial);
      return initial;
    }
    const parsed = JSON.parse(raw);
    const hasValidStart =
      typeof parsed?.startedAt === 'string' &&
      !Number.isNaN(new Date(parsed.startedAt).getTime());

    const normalized = {
      startedAt: hasValidStart ? parsed.startedAt : new Date().toISOString(),
      profile: normalizeProfile(parsed?.profile),
      splits: Array.isArray(parsed?.splits) ? parsed.splits : [],
      sessions: Array.isArray(parsed?.sessions) ? parsed.sessions : [],
      weightLogs: Array.isArray(parsed?.weightLogs) ? parsed.weightLogs : [],
      activeWorkout: parsed?.activeWorkout || null,
      customModelEnabled: parsed?.customModelEnabled === true,
      reminder: parsed?.reminder || { enabled: false, time: '', lastNotifiedDay: null },
    };
    if (!hasValidStart) {
      saveLocalData(normalized);
    }
    return normalized;
  } catch (err) {
    console.error('Failed to read device storage, starting fresh:', err);
    return createInitialLocalData();
  }
};

// ============================================================================
// DYNAMIC THREE.JS + GLTFLOADER LOADER
// ============================================================================
const loadThreeAndGLTF = () => Promise.resolve({ ...ThreeModule, GLTFLoader });

// ============================================================================
// 3D SCULPTED MATTE-CLAY MUSCLE MANNEQUIN (Full-Screen Studio, No Shadows)
// ============================================================================
const DEFAULT_CAMERA_VIEW = {
  rotY: 0.22, // Slight natural three-quarter angle on load
  rotX: 0.02,
  zoom: 5.85,
  panY: 0.0,
};

const CAMERA_LIMITS = {
  minRotX: -0.58,
  maxRotX: 0.58,
  minZoom: 2.8,
  maxZoom: 9.0,
  minPanY: -0.95,
  maxPanY: 0.95,
};

const disposeObject3D = (object) => {
  if (!object) return;
  object.traverse((child) => {
    if (child.geometry) {
      child.geometry.dispose();
    }
    if (child.material) {
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose());
      } else {
        child.material.dispose();
      }
    }
  });
};

const MuscleMannequin3D = ({
  dailyMuscleSets,
  selectedMuscle,
  onSelectMuscle,
  customModelUrl,
  defaultModelUrl,
  compact = false,
}) => {
  const containerRef = useRef(null);
  const [isViewModified, setIsViewModified] = useState(false);
  const effectiveModelUrl = customModelUrl || defaultModelUrl || null;
  const effectiveModelUrlRef = useRef(effectiveModelUrl);
  effectiveModelUrlRef.current = effectiveModelUrl;

  const sceneStateRef = useRef({
    muscleMeshes: {},
    spatialMeshes: [],
    interactiveMeshes: [],
    auraMat: null,
    auraTargetColor: null,
    rootGroup: null,
    THREE: null,
    loadedUrl: '__UNINITIALIZED__',
  });

  // Shared mutable camera/orbit state so touch, mouse, wheel, and reset buttons stay in sync
  const viewControlRef = useRef({
    rotY: DEFAULT_CAMERA_VIEW.rotY,
    rotX: DEFAULT_CAMERA_VIEW.rotX,
    targetRotY: DEFAULT_CAMERA_VIEW.rotY,
    targetRotX: DEFAULT_CAMERA_VIEW.rotX,
    zoom: DEFAULT_CAMERA_VIEW.zoom,
    targetZoom: DEFAULT_CAMERA_VIEW.zoom,
    panY: DEFAULT_CAMERA_VIEW.panY,
    targetPanY: DEFAULT_CAMERA_VIEW.panY,
    velY: 0,
    velX: 0,
    isResetting: false,
    modified: false,
  });

  const dailyMuscleSetsRef = useRef(dailyMuscleSets);
  dailyMuscleSetsRef.current = dailyMuscleSets;

  const selectedMuscleRef = useRef(selectedMuscle);
  selectedMuscleRef.current = selectedMuscle;

  const onSelectMuscleRef = useRef(onSelectMuscle);
  onSelectMuscleRef.current = onSelectMuscle;

  const syncViewModifiedFlag = useCallback(() => {
    const v = viewControlRef.current;
    const isChanged =
      Math.abs(v.targetRotY - DEFAULT_CAMERA_VIEW.rotY) > 0.04 ||
      Math.abs(v.targetRotX - DEFAULT_CAMERA_VIEW.rotX) > 0.03 ||
      Math.abs(v.targetZoom - DEFAULT_CAMERA_VIEW.zoom) > 0.12 ||
      Math.abs(v.targetPanY - DEFAULT_CAMERA_VIEW.panY) > 0.04;
    if (v.modified !== isChanged) {
      v.modified = isChanged;
      setIsViewModified(isChanged);
    }
  }, []);

  const handleZoomBy = useCallback(
    (delta) => {
      const v = viewControlRef.current;
      v.isResetting = false;
      v.targetZoom = Math.max(
        CAMERA_LIMITS.minZoom,
        Math.min(CAMERA_LIMITS.maxZoom, v.targetZoom + delta)
      );
      syncViewModifiedFlag();
    },
    [syncViewModifiedFlag]
  );

  const handleResetView = useCallback(() => {
    const v = viewControlRef.current;
    // Normalize current angle near default so reset takes the shortest rotational path
    const twoPi = Math.PI * 2;
    const diff =
      ((((v.rotY - DEFAULT_CAMERA_VIEW.rotY) % twoPi) + twoPi + Math.PI) % twoPi) -
      Math.PI;
    v.rotY = DEFAULT_CAMERA_VIEW.rotY + diff;
    v.targetRotY = DEFAULT_CAMERA_VIEW.rotY;
    v.targetRotX = DEFAULT_CAMERA_VIEW.rotX;
    v.targetZoom = DEFAULT_CAMERA_VIEW.zoom;
    v.targetPanY = DEFAULT_CAMERA_VIEW.panY;
    v.velY = 0;
    v.velX = 0;
    v.isResetting = true;
    v.modified = false;
    setIsViewModified(false);
    onSelectMuscleRef.current(null);
  }, []);

  const setFigureView = useCallback((angle) => {
    const v = viewControlRef.current;
    const delta = Math.atan2(Math.sin(angle - v.rotY), Math.cos(angle - v.rotY));
    v.targetRotY = v.rotY + delta;
    v.targetRotX = 0;
    v.targetZoom = DEFAULT_CAMERA_VIEW.zoom;
    v.targetPanY = 0;
    v.velY = 0;
    v.velX = 0;
    v.isResetting = true;
    syncViewModifiedFlag();
  }, [syncViewModifiedFlag]);

  // Compute matte clay color tint per muscle based on daily sets and selection
  const updateMuscleColors = useCallback(() => {
    const { muscleMeshes, spatialMeshes, auraTargetColor, THREE } = sceneStateRef.current;
    if (!THREE) return;

    const setsMap = dailyMuscleSetsRef.current || {};
    const activeMuscle = selectedMuscleRef.current;
    const colorFor = (muscle) => getMuscleStatus(setsMap[muscle] || 0).color;

    // 1. Update separately named muscle sub-meshes (default figure or multi-mesh .glb)
    if (muscleMeshes) {
      Object.entries(muscleMeshes).forEach(([muscle, meshes]) => {
        const sets = setsMap[muscle] || 0;
        const status = getMuscleStatus(sets, muscle);

        const isSelected = activeMuscle === muscle;
        const targetHex = colorFor(muscle);
        const emissiveHex = isSelected ? targetHex : '#000000';
        const emissiveIntensity = isSelected ? 0.16 : 0;

        meshes.forEach((mesh) => {
          if (mesh.material) {
            mesh.material.color.set(targetHex).convertSRGBToLinear();
            mesh.material.emissive.set(emissiveHex);
            mesh.material.emissiveIntensity = emissiveIntensity;
          }
        });
      });
    }

    // 2. Update vertex-colored continuous anatomical .glb meshes
    if (spatialMeshes && spatialMeshes.length > 0) {
      const baseColor = new THREE.Color('#A5A8A3').convertSRGBToLinear();
      const liftColor = new THREE.Color('#ECEAE4').convertSRGBToLinear();
      const palette = MUSCLE_GROUPS.map((muscle) => {
        const sets = setsMap[muscle] || 0;
        const status = getMuscleStatus(sets, muscle);
        const col = new THREE.Color(
          colorFor(muscle)
        ).convertSRGBToLinear();
        if (activeMuscle === muscle) {
          col.lerp(liftColor, status.level === 'neutral' ? 0.22 : 0.10);
        }
        return col;
      });

      spatialMeshes.forEach(({ mesh, vertexMuscles }) => {
        const colorAttr = mesh.geometry?.attributes?.color;
        if (!colorAttr || !vertexMuscles) return;
        const arr = colorAttr.array;
        for (let i = 0; i < vertexMuscles.length; i += 1) {
          const mIdx = vertexMuscles[i];
          const c = mIdx >= 0 ? palette[mIdx] : baseColor;
          const o = i * 3;
          arr[o] = c.r;
          arr[o + 1] = c.g;
          arr[o + 2] = c.b;
        }
        colorAttr.needsUpdate = true;
        softenSableColors(mesh.geometry);
      });
    }

    if (auraTargetColor) {
      const focusStatus = activeMuscle
        ? getMuscleStatus(setsMap[activeMuscle] || 0)
        : null;
      auraTargetColor.set(focusStatus && focusStatus.level !== 'neutral' ? focusStatus.color : '#75698D');
    }
  }, []);

  // Build sculpted anatomical matte-clay figure in A-pose
  const buildProceduralFigure = useCallback((THREE) => {
    const group = new THREE.Group();
    const muscleMeshes = {};
    const interactiveMeshes = [];

    const clayBaseMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#53575D'),
      roughness: 0.72,
      metalness: 0.06,
      envMapIntensity: 0.25,
    });

    const createMuscleMat = () =>
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#494E54'),
        roughness: 0.68,
        metalness: 0.07,
        envMapIntensity: 1.0,
      });

    const registerMesh = (mesh, muscleName) => {
      if (muscleName) {
        mesh.userData.muscle = muscleName;
        if (!muscleMeshes[muscleName]) muscleMeshes[muscleName] = [];
        muscleMeshes[muscleName].push(mesh);
        interactiveMeshes.push(mesh);
      }
      group.add(mesh);
      return mesh;
    };

    const addMusclePart = (muscleName, pos, scale, rot = [0, 0, 0], segs = 22) => {
      const geo = new THREE.SphereGeometry(1, segs, segs);
      const mesh = new THREE.Mesh(geo, createMuscleMat());
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.scale.set(scale[0], scale[1], scale[2]);
      mesh.rotation.set(rot[0], rot[1], rot[2]);
      return registerMesh(mesh, muscleName);
    };

    // ------------------------------------------------------------------
    // SCULPTED BASE BODY (Torso, Neck, Head, Arms, Legs)
    // ------------------------------------------------------------------
    const torsoPoints = [
      new THREE.Vector2(0.01, -0.09),
      new THREE.Vector2(0.145, -0.05),
      new THREE.Vector2(0.185, 0.04),
      new THREE.Vector2(0.165, 0.16),
      new THREE.Vector2(0.162, 0.28),
      new THREE.Vector2(0.195, 0.44),
      new THREE.Vector2(0.242, 0.62),
      new THREE.Vector2(0.228, 0.72),
      new THREE.Vector2(0.105, 0.79),
      new THREE.Vector2(0.068, 0.85),
      new THREE.Vector2(0.066, 0.93),
    ];
    const torsoGeo = new THREE.LatheGeometry(torsoPoints, 32);
    const torsoMesh = new THREE.Mesh(torsoGeo, clayBaseMat);
    torsoMesh.scale.set(1.06, 1, 0.68);
    group.add(torsoMesh);

    // Sculpted Head (Lathe cranium + jaw)
    const headPoints = [
      new THREE.Vector2(0.01, 0.92),
      new THREE.Vector2(0.072, 0.94),
      new THREE.Vector2(0.102, 1.02),
      new THREE.Vector2(0.112, 1.12),
      new THREE.Vector2(0.095, 1.21),
      new THREE.Vector2(0.01, 1.24),
    ];
    const headGeo = new THREE.LatheGeometry(headPoints, 28);
    const headMesh = new THREE.Mesh(headGeo, clayBaseMat);
    headMesh.scale.set(0.95, 1, 1.08);
    headMesh.position.set(0, 0, 0.015);
    group.add(headMesh);

    // Subtle brow & jaw planes
    const browMesh = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 16), clayBaseMat);
    browMesh.scale.set(1.3, 0.35, 0.55);
    browMesh.position.set(0, 1.1, 0.095);
    group.add(browMesh);

    // Sculpted A-Pose Arms (Core structural tubes + hands)
    [-1, 1].forEach((side) => {
      const armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.255, 0.68, -0.01),
        new THREE.Vector3(side * 0.345, 0.45, -0.015),
        new THREE.Vector3(side * 0.425, 0.25, 0.01),
        new THREE.Vector3(side * 0.51, 0.04, 0.04),
      ]);
      const armTube = new THREE.TubeGeometry(armCurve, 24, 0.046, 16, false);
      const armMesh = new THREE.Mesh(armTube, clayBaseMat);
      group.add(armMesh);

      // Sculpted Hand
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 16, 16), clayBaseMat);
      hand.scale.set(0.72, 1.45, 0.42);
      hand.position.set(side * 0.54, -0.03, 0.055);
      hand.rotation.set(0.15, 0, side * 0.28);
      group.add(hand);
    });

    // Sculpted A-Pose Legs (Core structural tubes + knees + feet)
    [-1, 1].forEach((side) => {
      const legCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.115, -0.02, 0),
        new THREE.Vector3(side * 0.138, -0.34, 0.018),
        new THREE.Vector3(side * 0.145, -0.58, 0.015),
        new THREE.Vector3(side * 0.155, -0.84, -0.012),
        new THREE.Vector3(side * 0.165, -1.07, -0.015),
      ]);
      const legTube = new THREE.TubeGeometry(legCurve, 28, 0.056, 18, false);
      const legMesh = new THREE.Mesh(legTube, clayBaseMat);
      group.add(legMesh);

      // Kneecap
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 16), clayBaseMat);
      knee.scale.set(0.92, 0.96, 0.65);
      knee.position.set(side * 0.145, -0.57, 0.052);
      group.add(knee);

      // Sculpted Foot (rests cleanly on matte turntable surface at y = -1.16)
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.058, 18, 16), clayBaseMat);
      foot.scale.set(0.92, 0.56, 1.88);
      foot.position.set(side * 0.168, -1.125, 0.052);
      foot.rotation.set(0, side * 0.14, 0);
      group.add(foot);
    });

    // ------------------------------------------------------------------
    // SCULPTED ANATOMICAL MUSCLE GROUPS (Interactive & Color-Mapped)
    // ------------------------------------------------------------------
    [-1, 1].forEach((side) => {
      // Chest (Upper & Lower Pectoral Lobes)
      addMusclePart('Chest', [side * 0.112, 0.615, 0.125], [0.118, 0.072, 0.052], [0.12, side * 0.24, side * -0.14]);
      addMusclePart('Chest', [side * 0.105, 0.545, 0.132], [0.112, 0.068, 0.056], [-0.08, side * 0.2, side * -0.06]);

      // Shoulders (Anterior, Lateral & Posterior Deltoid Heads)
      addMusclePart('Shoulders', [side * 0.268, 0.675, 0.032], [0.068, 0.088, 0.068], [0.15, 0, side * 0.24]);
      addMusclePart('Shoulders', [side * 0.292, 0.655, -0.012], [0.064, 0.095, 0.066], [0, 0, side * 0.34]);
      addMusclePart('Shoulders', [side * 0.258, 0.665, -0.058], [0.066, 0.084, 0.064], [-0.15, 0, side * 0.22]);

      // Biceps (Upper Arm Front)
      addMusclePart('Biceps', [side * 0.335, 0.485, 0.024], [0.048, 0.118, 0.052], [0.08, 0, side * 0.36]);

      // Triceps (Upper Arm Rear & Lateral)
      addMusclePart('Triceps', [side * 0.348, 0.49, -0.042], [0.05, 0.124, 0.054], [-0.06, 0, side * 0.36]);

      // Forearms (Brachioradialis & Flexors)
      addMusclePart('Forearms', [side * 0.448, 0.225, 0.028], [0.044, 0.128, 0.046], [0.12, 0, side * 0.38]);

      // Traps (Upper Slope & Mid-Back)
      addMusclePart('Traps', [side * 0.122, 0.768, -0.034], [0.11, 0.068, 0.068], [-0.18, side * -0.25, side * -0.45]);
      addMusclePart('Traps', [side * 0.068, 0.645, -0.115], [0.086, 0.132, 0.054], [0.1, side * -0.16, side * -0.12]);

      // Lats (Upper & Mid Back Sweep)
      addMusclePart('Lats', [side * 0.168, 0.515, -0.082], [0.112, 0.175, 0.068], [0.08, side * -0.42, side * 0.16]);

      // Lower Back (Spinal Erectors)
      addMusclePart('Lower Back', [side * 0.068, 0.265, -0.098], [0.064, 0.138, 0.052], [0.05, side * -0.14, 0]);

      // Abs (Obliques)
      addMusclePart('Abs', [side * 0.148, 0.285, 0.048], [0.058, 0.142, 0.062], [0, side * 0.48, side * -0.08]);

      // Glutes
      addMusclePart('Glutes', [side * 0.105, -0.025, -0.098], [0.108, 0.136, 0.092], [-0.08, side * -0.15, 0]);

      // Quads (Rectus Femoris & Vastus Sweep)
      addMusclePart('Quads', [side * 0.132, -0.315, 0.062], [0.078, 0.228, 0.074], [0.04, side * 0.1, side * -0.05]);
      addMusclePart('Quads', [side * 0.168, -0.335, 0.026], [0.064, 0.202, 0.068], [0.02, side * 0.25, side * -0.06]);

      // Hamstrings (Posterior Thigh)
      addMusclePart('Hamstrings', [side * 0.135, -0.335, -0.048], [0.076, 0.212, 0.072], [-0.04, side * -0.1, side * -0.04]);

      // Calves (Gastrocnemius Heads)
      addMusclePart('Calves', [side * 0.158, -0.785, -0.054], [0.058, 0.152, 0.06], [-0.06, side * -0.12, side * -0.03]);
    });

    // Abs (Center Rectus Abdominis Blocks)
    [
      [0.425, 0.122, 0.046],
      [0.325, 0.124, 0.045],
      [0.225, 0.12, 0.046],
      [0.125, 0.112, 0.052],
    ].forEach(([y, z, h]) => {
      [-1, 1].forEach((side) => {
        addMusclePart('Abs', [side * 0.048, y, z], [0.048, h, 0.034], [0, side * 0.14, 0], 16);
      });
    });

    return { group, muscleMeshes, interactiveMeshes };
  }, []);

  // Swap procedural or custom/bundled .glb model into the rootGroup
  const loadModelIntoScene = useCallback(
    async (THREE, rootGroup, modelUrl) => {
      sceneStateRef.current.loadedUrl = modelUrl;

      while (rootGroup.children.length > 0) {
        const oldChild = rootGroup.children[0];
        rootGroup.remove(oldChild);
        disposeObject3D(oldChild);
      }

      if (!modelUrl || !THREE.GLTFLoader) {
        const built = buildProceduralFigure(THREE);
        rootGroup.add(built.group);
        sceneStateRef.current.muscleMeshes = built.muscleMeshes;
        sceneStateRef.current.spatialMeshes = [];
        sceneStateRef.current.interactiveMeshes = built.interactiveMeshes;
        updateMuscleColors();
        return;
      }

      try {
        const loader = new THREE.GLTFLoader();
        const gltf = await new Promise((res, rej) =>
          loader.load(modelUrl, res, undefined, rej)
        );

        // Guard against stale async load if another model replaced it while loading
        if (sceneStateRef.current.loadedUrl !== modelUrl) {
          disposeObject3D(gltf.scene);
          return;
        }

        const model = gltf.scene;

        // Auto-center & normalize scale so feet sit cleanly on the matte turntable
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const targetHeight = 2.38;
        const scale = targetHeight / maxDim;
        const turntableSurfaceY = -1.16;
        model.scale.setScalar(scale);
        model.position.set(
          -center.x * scale,
          turntableSurfaceY - box.min.y * scale,
          -center.z * scale
        );

        const muscleMeshes = {};
        const spatialMeshes = [];
        const interactiveMeshes = [];
        const allMeshes = [];

        model.traverse((child) => {
          if (child.isMesh) {
            allMeshes.push(child);
            const combinedName = `${child.name || ''} ${child.parent?.name || ''}`;
            const matchedMuscle = matchMeshNameToMuscle(combinedName);
            const lowerName = combinedName.toLowerCase();
            const isEye = lowerName.includes('eye') || lowerName.includes('sphere');
            // Match GLB material tokens: Warm gray sculpt clay (0.72) & Unpainted eye clay (0.48)
            child.material = new THREE.MeshStandardMaterial({
              color: new THREE.Color(
                matchedMuscle ? '#A0A49F' : isEye ? '#929690' : '#A5A8A3'
              ),
              roughness: isEye ? 0.48 : 0.72,
              metalness: 0.0,
              envMapIntensity: 0.25,
              side: THREE.DoubleSide,
            });
            if (!isEye && !lowerName.includes('finger')) applySableClayTexture(child.material);
            if (matchedMuscle) {
              child.userData.muscle = matchedMuscle;
              if (!muscleMeshes[matchedMuscle]) muscleMeshes[matchedMuscle] = [];
              muscleMeshes[matchedMuscle].push(child);
              interactiveMeshes.push(child);
            }
          }
        });

        // If the loaded .glb is a continuous anatomical surface without separately
        // named muscle sub-meshes, enable spatial anatomical vertex-color mapping
        if (Object.keys(muscleMeshes).length === 0 && allMeshes.length > 0) {
          allMeshes.forEach((mesh) => {
            const lowerName = `${mesh.name || ''} ${mesh.parent?.name || ''}`.toLowerCase();
            const posAttr = mesh.geometry?.attributes?.position;
            if (
              !posAttr ||
              posAttr.count < 1500 ||
              lowerName.includes('eye') ||
              lowerName.includes('sphere') ||
              lowerName.includes('finger')
            ) {
              return;
            }

            if (!mesh.geometry.attributes.normal) {
              mesh.geometry.computeVertexNormals();
            }
            const normAttr = mesh.geometry.attributes.normal;
            mesh.geometry.computeBoundingBox();
            const gBox = mesh.geometry.boundingBox;
            const gHeight = Math.max(gBox.max.y - gBox.min.y, 0.001);
            const gCenterX = (gBox.min.x + gBox.max.x) * 0.5;

            // Find the torso's local Z midpoint so feet don't skew front/back split
            let torsoMinZ = Infinity;
            let torsoMaxZ = -Infinity;
            for (let i = 0; i < posAttr.count; i += 1) {
              const ny = (posAttr.getY(i) - gBox.min.y) / gHeight;
              const ax = Math.abs(posAttr.getX(i) - gCenterX) / gHeight;
              if (ny >= 0.56 && ny <= 0.78 && ax < 0.11) {
                const z = posAttr.getZ(i);
                if (z < torsoMinZ) torsoMinZ = z;
                if (z > torsoMaxZ) torsoMaxZ = z;
              }
            }
            const torsoCenterZ =
              Number.isFinite(torsoMinZ) && Number.isFinite(torsoMaxZ)
                ? (torsoMinZ + torsoMaxZ) * 0.5
                : (gBox.min.z + gBox.max.z) * 0.5;

            const vertexMuscles = new Int8Array(posAttr.count);
            for (let i = 0; i < posAttr.count; i += 1) {
              const nx = (posAttr.getX(i) - gCenterX) / gHeight;
              const ny = (posAttr.getY(i) - gBox.min.y) / gHeight;
              const nz = (posAttr.getZ(i) - torsoCenterZ) / gHeight;
              const normalZ = normAttr ? normAttr.getZ(i) : 0;
              vertexMuscles[i] = classifyAnatomicalPoint(nx, ny, nz, normalZ);
            }

            const colorArray = new Float32Array(posAttr.count * 3);
            mesh.geometry.setAttribute(
              'color',
              new THREE.BufferAttribute(colorArray, 3)
            );
            mesh.material = new THREE.MeshStandardMaterial({
              color: new THREE.Color('#FFFFFF'),
              vertexColors: true,
              roughness: 0.72,
              metalness: 0.0,
              envMapIntensity: 0.25,
              side: THREE.DoubleSide,
            });

            applySableClayTexture(mesh.material);

            const normBounds = {
              minY: gBox.min.y,
              height: gHeight,
              centerX: gCenterX,
              torsoCenterZ,
            };
            mesh.userData.isSpatialBody = true;
            mesh.userData.normBounds = normBounds;
            spatialMeshes.push({ mesh, vertexMuscles, normBounds });
            interactiveMeshes.push(mesh);
          });
        }

        rootGroup.add(model);
        sceneStateRef.current.muscleMeshes = muscleMeshes;
        sceneStateRef.current.spatialMeshes = spatialMeshes;
        sceneStateRef.current.interactiveMeshes = interactiveMeshes;
        updateMuscleColors();
      } catch (err) {
        console.error('Failed to load 3D model, falling back to sculpted figure:', err);
        const built = buildProceduralFigure(THREE);
        rootGroup.add(built.group);
        sceneStateRef.current.muscleMeshes = built.muscleMeshes;
        sceneStateRef.current.spatialMeshes = [];
        sceneStateRef.current.interactiveMeshes = built.interactiveMeshes;
        updateMuscleColors();
      }
    },
    [buildProceduralFigure, updateMuscleColors]
  );

  // Initialize Three.js Studio Scene once
  useEffect(() => {
    let mounted = true;
    let renderer = null;
    let animId = null;
    let resizeObserver = null;
    let pmremGenerator = null;
    let envRT = null;
    let cleanupListeners = null;

    loadThreeAndGLTF()
      .then((THREE) => {
        if (!mounted || !containerRef.current) return;
        const container = containerRef.current;
        const width = container.clientWidth || window.innerWidth || 390;
        const height = container.clientHeight || window.innerHeight || 720;

        const scene = new THREE.Scene();

        const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 100);
        camera.position.set(0, 0.16, DEFAULT_CAMERA_VIEW.zoom);
        camera.lookAt(0, -0.06, 0);

        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
        renderer.setClearColor(0x0d0b14, 1);
        renderer.setSize(width, height);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.95;
        renderer.shadowMap.enabled = false;

        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        // ------------------------------------------------------------------
        // PROCEDURAL STUDIO SOFTBOX IBL (Ray-Traced-Style Soft Reflections)
        // ------------------------------------------------------------------
        pmremGenerator = new THREE.PMREMGenerator(renderer);
        const envScene = new THREE.Scene();
        envScene.background = new THREE.Color(0x0d0b14);

        const addSoftbox = (color, pos, scale, rot) => {
          const box = new THREE.Mesh(
            new THREE.PlaneGeometry(scale[0], scale[1]),
            new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
          );
          box.position.set(pos[0], pos[1], pos[2]);
          box.rotation.set(rot[0], rot[1], rot[2]);
          envScene.add(box);
        };
        // Overhead skylight softbox
        addSoftbox(0xf4efe6, [0, 5.5, 1.5], [7, 4], [Math.PI / 2, 0, 0]);
        // Warm left grazing strip
        addSoftbox(0xdfd3c2, [-5.2, 1.5, -2.5], [3.5, 8], [0, Math.PI / 2.6, 0]);
        // Cool muted-sage right rim strip
        addSoftbox(0xb4c2b2, [5.2, 1.0, -2.5], [3.5, 8], [0, -Math.PI / 2.6, 0]);
        // Subtle warm bounce from below
        addSoftbox(0x26221e, [0, -4.5, 0], [8, 8], [-Math.PI / 2, 0, 0]);

        envRT = pmremGenerator.fromScene(envScene, 0.04);
        scene.environment = envRT.texture;

        // ------------------------------------------------------------------
        // STUDIO LIGHTING RIG (Clean Sculpted Key + Grazing Rim, No Shadows)
        // ------------------------------------------------------------------
        scene.add(new THREE.HemisphereLight(0xece8df, 0x101214, 0.36));

        const keyLight = new THREE.DirectionalLight(0xfff5e8, 0.90);
        keyLight.position.set(-1.8, 2.7, 3.4);
        scene.add(keyLight);

        // Warm Back-Left Rim Light — traces silhouette edges cleanly
        const rimLeft = new THREE.DirectionalLight(0xf3eadc, 0.75);
        rimLeft.position.set(-2.3, 1.9, -2.6);
        scene.add(rimLeft);

        // Muted Sage-Stone Back-Right Kicker
        const rimRight = new THREE.DirectionalLight(0xc2cfc0, 0.55);
        rimRight.position.set(2.4, 0.9, -2.3);
        scene.add(rimRight);

        // Subtle Warm Under-Fill (Simulated GI)
        const bounceLight = new THREE.PointLight(0xb8926a, 0.18, 5.2);
        bounceLight.position.set(0, -1.12, 0.85);
        scene.add(bounceLight);

        // ------------------------------------------------------------------
        // FULL-SCREEN BLACK STUDIO BACKDROP WITH SUBTLE HINTS OF LIGHT
        // ------------------------------------------------------------------
        const initialAuraColor = new THREE.Color('#8374B8');
        sceneStateRef.current.auraTargetColor = initialAuraColor.clone();

        const auraMat = new THREE.ShaderMaterial({
          depthTest: false,
          depthWrite: false,
          uniforms: {
            uTime: { value: 0 },
            uRotY: { value: 0 },
            uRotX: { value: 0 },
            uResolution: { value: new THREE.Vector2(width, height) },
            uColor: { value: initialAuraColor },
          },
          vertexShader: `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = vec4(position.xy, 0.9999, 1.0);
            }
          `,
          fragmentShader: `
            uniform float uTime;
            uniform float uRotY;
            uniform float uRotX;
            uniform vec2 uResolution;
            uniform vec3 uColor;
            varying vec2 vUv;

            float hash(vec2 p) {
              return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
            }

            void main() {
              float aspect = uResolution.x / max(uResolution.y, 1.0);


              vec2 p = vUv - vec2(0.5 - sin(uRotY) * 0.012, 0.53 + uRotX * 0.015);
              p.x *= aspect;
              vec2 q = p * vec2(1.0, 0.78);
              float dist = length(q);
              float pool = exp(-dist * 4.2);
              float topLight = exp(-length(vec2(p.x, (vUv.y - 1.03) * 0.8)) * 3.0);
              vec3 col = vec3(0.035, 0.041, 0.043)
                + mix(vec3(0.78, 0.80, 0.75), uColor, 0.25) * pool * 0.20
                + vec3(0.77, 0.72, 0.62) * topLight * 0.045;
              // Fine concentric etching and a faint woven surface in the light pool.
              float contour = abs(fract(dist * 30.0 + 0.5) - 0.5);
              float etched = 1.0 - smoothstep(0.012, 0.065, contour);
              float weave = sin((p.x + p.y * 0.7) * 750.0)
                * sin((p.x - p.y * 0.7) * 750.0);
              float mask = exp(-dist * 4.0) * smoothstep(0.09, 0.22, dist);
              col += vec3(0.60, 0.65, 0.60) * etched * mask * 0.035;
              col += weave * mask * 0.007;
              col += (hash(gl_FragCoord.xy) - 0.5) * 0.014;
              gl_FragColor = vec4(col, 1.0);


            }
          `,
        });
        sceneStateRef.current.auraMat = auraMat;

        const auraBackdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), auraMat);
        auraBackdrop.frustumCulled = false;
        auraBackdrop.renderOrder = -100;
        scene.add(auraBackdrop);

        // ------------------------------------------------------------------
        // CENTERED MATTE TURNTABLE CIRCLE BENEATH THE FIGURE
        // ------------------------------------------------------------------
        const turntableGroup = new THREE.Group();
        const circleY = -1.17;

        const baseDisc = new THREE.Mesh(
          new THREE.CircleGeometry(0.72, 72),
          new THREE.MeshStandardMaterial({
            color: new THREE.Color('#252c26').convertSRGBToLinear(),
            envMapIntensity: 0.25,
            roughness: 0.9,
            metalness: 0.06,
            transparent: true,
            opacity: 0.78,
            side: THREE.DoubleSide,
          })
        );
        baseDisc.rotation.x = -Math.PI / 2;
        baseDisc.position.y = circleY - 0.002;
        turntableGroup.add(baseDisc);

        const plinth = new THREE.Mesh(
          new THREE.CylinderGeometry(0.72, 0.735, 0.045, 96),
          new THREE.MeshStandardMaterial({ color: new THREE.Color(0x343b35).convertSRGBToLinear(), roughness: 0.72, metalness: 0.22, envMapIntensity: 0.25 })
        );
        plinth.position.y = circleY - 0.027;
        turntableGroup.add(plinth);

        const outerRing = new THREE.Mesh(
          new THREE.RingGeometry(0.71, 0.724, 80),
          new THREE.MeshBasicMaterial({
            color: new THREE.Color('#ECEAE4'),
            transparent: true,
            opacity: 0.38,
            side: THREE.DoubleSide,
          })
        );
        outerRing.rotation.x = -Math.PI / 2;
        outerRing.position.y = circleY;
        turntableGroup.add(outerRing);

        const innerRing = new THREE.Mesh(
          new THREE.RingGeometry(0.48, 0.488, 64),
          new THREE.MeshBasicMaterial({
            color: new THREE.Color('#8A8D8F'),
            transparent: true,
            opacity: 0.16,
            side: THREE.DoubleSide,
          })
        );
        innerRing.rotation.x = -Math.PI / 2;
        innerRing.position.y = circleY + 0.001;
        turntableGroup.add(innerRing);

        const haloRing = new THREE.Mesh(
          new THREE.RingGeometry(0.88, 0.888, 80),
          new THREE.MeshBasicMaterial({
            color: new THREE.Color('#8A8D8F'),
            transparent: true,
            opacity: 0.09,
            side: THREE.DoubleSide,
          })
        );
        haloRing.rotation.x = -Math.PI / 2;
        haloRing.position.y = circleY - 0.001;
        turntableGroup.add(haloRing);

        const tickMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color('#ECEAE4'),
          transparent: true,
          opacity: 0.3,
          side: THREE.DoubleSide,
        });
        [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].forEach((angle) => {
          const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.014, 0.055), tickMat);
          tick.rotation.x = -Math.PI / 2;
          tick.rotation.z = -angle;
          tick.position.set(
            Math.sin(angle) * 0.72,
            circleY + 0.002,
            Math.cos(angle) * 0.72
          );
          turntableGroup.add(tick);
        });

        scene.add(turntableGroup);

        const rootGroup = new THREE.Group();
        scene.add(rootGroup);

        sceneStateRef.current.rootGroup = rootGroup;
        sceneStateRef.current.THREE = THREE;

        loadModelIntoScene(THREE, rootGroup, effectiveModelUrlRef.current);

        // ------------------------------------------------------------------
        // INTERACTION: 360° ROTATION, PINCH-ZOOM, 2-FINGER PAN, WHEEL, RESET
        // ------------------------------------------------------------------
        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        const activePointers = new Map();

        let isDragging = false;
        let isPinching = false;
        let lastX = 0;
        let lastY = 0;
        let lastPinchDist = 0;
        let lastMidY = 0;
        let movedDist = 0;
        let hadMultiTouch = false;
        let lastTapTime = 0;

        const getTwoPointerMetrics = () => {
          const pts = Array.from(activePointers.values());
          const dx = pts[0].x - pts[1].x;
          const dy = pts[0].y - pts[1].y;
          return {
            dist: Math.hypot(dx, dy),
            midY: (pts[0].y + pts[1].y) * 0.5,
          };
        };

        const onPointerDown = (e) => {
          const v = viewControlRef.current;
          v.isResetting = false;
          activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

          if (activePointers.size === 1) {
            isDragging = true;
            isPinching = false;
            hadMultiTouch = false;
            lastX = e.clientX;
            lastY = e.clientY;
            movedDist = 0;
            v.velY = 0;
            v.velX = 0;
          } else if (activePointers.size === 2) {
            isDragging = false;
            isPinching = true;
            hadMultiTouch = true;
            v.velY = 0;
            v.velX = 0;
            const metrics = getTwoPointerMetrics();
            lastPinchDist = metrics.dist;
            lastMidY = metrics.midY;
          }
        };

        const onPointerMove = (e) => {
          if (!activePointers.has(e.pointerId)) return;
          activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const v = viewControlRef.current;

          if (activePointers.size === 2 && isPinching) {
            const metrics = getTwoPointerMetrics();
            const pinchDelta = metrics.dist - lastPinchDist;
            const panDeltaY = metrics.midY - lastMidY;

            // Two-finger pinch adjusts zoom smoothly
            v.targetZoom = Math.max(
              CAMERA_LIMITS.minZoom,
              Math.min(CAMERA_LIMITS.maxZoom, v.targetZoom - pinchDelta * 0.015)
            );
            // Two-finger vertical drag pans camera up/down the figure
            const panScale = 0.0022 * (v.targetZoom / DEFAULT_CAMERA_VIEW.zoom);
            v.targetPanY = Math.max(
              CAMERA_LIMITS.minPanY,
              Math.min(CAMERA_LIMITS.maxPanY, v.targetPanY + panDeltaY * panScale)
            );

            lastPinchDist = metrics.dist;
            lastMidY = metrics.midY;
            movedDist += Math.abs(pinchDelta) + Math.abs(panDeltaY);
            syncViewModifiedFlag();
            return;
          }

          if (!isDragging || activePointers.size !== 1) return;
          const dx = e.clientX - lastX;
          const dy = e.clientY - lastY;
          movedDist += Math.hypot(dx, dy);
          lastX = e.clientX;
          lastY = e.clientY;

          // Right-click or Shift+drag pans vertically on desktop
          if (e.buttons === 2 || e.shiftKey) {
            const panScale = 0.0024 * (v.targetZoom / DEFAULT_CAMERA_VIEW.zoom);
            v.targetPanY = Math.max(
              CAMERA_LIMITS.minPanY,
              Math.min(CAMERA_LIMITS.maxPanY, v.targetPanY + dy * panScale)
            );
          } else {
            v.rotY += dx * 0.011;
            v.targetRotY = v.rotY;
            v.velY = dx * 0.009;
            v.rotX = Math.max(
              CAMERA_LIMITS.minRotX,
              Math.min(CAMERA_LIMITS.maxRotX, v.rotX + dy * 0.0055)
            );
            v.targetRotX = v.rotX;
            v.velX = dy * 0.003;
          }
          syncViewModifiedFlag();
        };

        const onPointerUp = (e) => {
          if (!activePointers.has(e.pointerId)) return;
          activePointers.delete(e.pointerId);

          if (activePointers.size === 1) {
            // Transition cleanly back to single-finger drag if one finger lifts after pinch
            const remaining = Array.from(activePointers.values())[0];
            isPinching = false;
            isDragging = true;
            lastX = remaining.x;
            lastY = remaining.y;
            return;
          }

          if (activePointers.size === 0) {
            const wasQuickTap = isDragging && !hadMultiTouch && movedDist < 7;
            isDragging = false;
            isPinching = false;

            if (wasQuickTap) {
              const rect = renderer.domElement.getBoundingClientRect();
              pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
              pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
              raycaster.setFromCamera(pointer, camera);

              const hits = raycaster.intersectObjects(
                sceneStateRef.current.interactiveMeshes || [],
                false
              );

              if (hits.length > 0) {
                const hit = hits[0];
                let hitMuscle = hit.object.userData.muscle || null;

                if (
                  !hitMuscle &&
                  hit.object.userData.isSpatialBody &&
                  hit.object.userData.normBounds
                ) {
                  const { minY, height, centerX, torsoCenterZ } =
                    hit.object.userData.normBounds;
                  const localPt = hit.object.worldToLocal(hit.point.clone());
                  const nx = (localPt.x - centerX) / height;
                  const ny = (localPt.y - minY) / height;
                  const nz = (localPt.z - torsoCenterZ) / height;
                  const normalZ = hit.face ? hit.face.normal.z : 0;
                  const mIdx = classifyAnatomicalPoint(nx, ny, nz, normalZ);
                  if (mIdx >= 0) hitMuscle = MUSCLE_GROUPS[mIdx];
                }

                if (hitMuscle) {
                  onSelectMuscleRef.current(
                    selectedMuscleRef.current === hitMuscle ? null : hitMuscle
                  );
                } else {
                  onSelectMuscleRef.current(null);
                }
              } else {
                // Double-tap on backdrop smoothly resets rotation, zoom, and pan
                const now = Date.now();
                if (now - lastTapTime < 320) {
                  handleResetView();
                  lastTapTime = 0;
                } else {
                  lastTapTime = now;
                  onSelectMuscleRef.current(null);
                }
              }
            }
          }
        };

        const onWheel = (e) => {
          e.preventDefault();
          const v = viewControlRef.current;
          v.isResetting = false;
          const zoomStep = e.deltaY * 0.0045;
          v.targetZoom = Math.max(
            CAMERA_LIMITS.minZoom,
            Math.min(CAMERA_LIMITS.maxZoom, v.targetZoom + zoomStep)
          );
          syncViewModifiedFlag();
        };

        const onContextMenu = (e) => e.preventDefault();

        const domEl = renderer.domElement;
        domEl.addEventListener('pointerdown', onPointerDown);
        domEl.addEventListener('wheel', onWheel, { passive: false });
        domEl.addEventListener('contextmenu', onContextMenu);
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerUp);

        cleanupListeners = () => {
          domEl.removeEventListener('pointerdown', onPointerDown);
          domEl.removeEventListener('wheel', onWheel);
          domEl.removeEventListener('contextmenu', onContextMenu);
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', onPointerUp);
          window.removeEventListener('pointercancel', onPointerUp);
        };

        // Responsive Full-Viewport Resize Observer
        resizeObserver = new ResizeObserver(() => {
          if (!containerRef.current || !renderer) return;
          const w = containerRef.current.clientWidth || window.innerWidth || 390;
          const h = containerRef.current.clientHeight || window.innerHeight || 720;
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
          if (sceneStateRef.current.auraMat) {
            sceneStateRef.current.auraMat.uniforms.uResolution.value.set(w, h);
          }
        });
        resizeObserver.observe(container);

        // Render Loop (smooth inertia + damped zoom/pan/reset)
        const clock = new THREE.Clock();
        const animate = () => {
          if (!mounted) return;
          animId = requestAnimationFrame(animate);
          const elapsed = clock.getElapsedTime();
          const v = viewControlRef.current;

          if (v.isResetting) {
            v.rotY += (v.targetRotY - v.rotY) * 0.14;
            v.rotX += (v.targetRotX - v.rotX) * 0.14;
            if (
              Math.abs(v.targetRotY - v.rotY) < 0.001 &&
              Math.abs(v.targetRotX - v.rotX) < 0.001 &&
              Math.abs(v.targetZoom - v.zoom) < 0.005 &&
              Math.abs(v.targetPanY - v.panY) < 0.002
            ) {
              v.rotY = v.targetRotY;
              v.rotX = v.targetRotX;
              v.zoom = v.targetZoom;
              v.panY = v.targetPanY;
              v.isResetting = false;
            }
          } else if (!isDragging && !isPinching) {
            v.rotY += v.velY;
            v.targetRotY = v.rotY;
            v.velY *= 0.93;
            if (Math.abs(v.velY) < 0.0001) v.velY = 0;

            v.rotX = Math.max(
              CAMERA_LIMITS.minRotX,
              Math.min(CAMERA_LIMITS.maxRotX, v.rotX + v.velX)
            );
            v.targetRotX = v.rotX;
            v.velX *= 0.88;
            if (Math.abs(v.velX) < 0.0001) v.velX = 0;
          }

          v.zoom += (v.targetZoom - v.zoom) * 0.14;
          v.panY += (v.targetPanY - v.panY) * 0.14;

          camera.position.set(0, 0.16 + v.panY, v.zoom);
          camera.lookAt(0, -0.06 + v.panY, 0);

          rootGroup.rotation.y = v.rotY;
          rootGroup.rotation.x = v.rotX;
          turntableGroup.rotation.y = v.rotY;
          turntableGroup.rotation.x = v.rotX;

          if (sceneStateRef.current.auraMat) {
            const mat = sceneStateRef.current.auraMat;
            mat.uniforms.uTime.value = elapsed;
            mat.uniforms.uRotY.value = v.rotY;
            mat.uniforms.uRotX.value = v.rotX;
            if (sceneStateRef.current.auraTargetColor) {
              mat.uniforms.uColor.value.lerp(sceneStateRef.current.auraTargetColor, 0.06);
            }
          }

          renderer.render(scene, camera);
        };
        animate();
      })
      .catch((err) => {
        console.error('Three.js initialization error:', err);
      });

    return () => {
      mounted = false;
      if (cleanupListeners) cleanupListeners();
      if (animId) cancelAnimationFrame(animId);
      if (resizeObserver) resizeObserver.disconnect();
      if (sceneStateRef.current.rootGroup) {
        disposeObject3D(sceneStateRef.current.rootGroup);
      }
      sceneStateRef.current.rootGroup = null;
      sceneStateRef.current.THREE = null;
      sceneStateRef.current.loadedUrl = '__UNINITIALIZED__';
      if (envRT) envRT.dispose();
      if (pmremGenerator) pmremGenerator.dispose();
      if (renderer) {
        renderer.dispose();
        if (renderer.domElement && renderer.domElement.parentNode) {
          renderer.domElement.parentNode.removeChild(renderer.domElement);
        }
      }
    };
  }, [loadModelIntoScene, handleResetView, syncViewModifiedFlag]);

  // Swap model cleanly in-place when bundled default or custom .glb changes (preserves WebGL & view)
  useEffect(() => {
    const { THREE, rootGroup, loadedUrl } = sceneStateRef.current;
    if (!THREE || !rootGroup) return;
    if (loadedUrl === effectiveModelUrl) return;
    loadModelIntoScene(THREE, rootGroup, effectiveModelUrl);
  }, [effectiveModelUrl, loadModelIntoScene]);

  // Keep muscle colors synced whenever weekly sets or selection changes
  useEffect(() => {
    updateMuscleColors();
  }, [dailyMuscleSets, selectedMuscle, updateMuscleColors]);

  const selectedSets = selectedMuscle ? dailyMuscleSets[selectedMuscle] || 0 : 0;
  const selectedStatus = getMuscleStatus(selectedSets, selectedMuscle);

  return (
    <div className={`sable-figure-stage ${compact ? 'sable-compact-figure' : 'fixed inset-0 w-screen h-screen z-0'} flex items-center justify-center overflow-hidden bg-[#0D0B14] `}>
      {/* Full-Screen Edge-to-Edge 3D Canvas */}
      <div
        ref={containerRef}
        className="sable-figure-canvas w-full h-full cursor-grab active:cursor-grabbing select-none touch-none"
        aria-label="Interactive 3D Muscle Mannequin"
      />

      {/* Quiet Matte Zoom & Reset View Controls */}
      {compact ? (
        <div className="sable-compact-views">
          <button type="button" onClick={() => setFigureView(0)}>Front</button>
          <button type="button" onClick={() => setFigureView(Math.PI)}>Back</button>
        </div>
      ) : <div className="sable-stage-controls fixed bottom-24 right-5 z-30 flex flex-col gap-2 pointer-events-auto">
        <button
          type="button"
          onClick={() => handleZoomBy(-0.9)}
          aria-label="Zoom in"
          className="w-10 h-10 rounded-full bg-[#151718]/90 border border-white/[0.08] flex items-center justify-center text-[#8A8D8F] hover:text-[#ECEAE4] hover:bg-[#1B1D1F] transition-colors duration-150"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => handleZoomBy(0.9)}
          aria-label="Zoom out"
          className="w-10 h-10 rounded-full bg-[#151718]/90 border border-white/[0.08] flex items-center justify-center text-[#8A8D8F] hover:text-[#ECEAE4] hover:bg-[#1B1D1F] transition-colors duration-150"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleResetView}
          aria-label="Reset 3D view"
          title="Reset view"
          className={`w-10 h-10 rounded-full border flex items-center justify-center transition-colors duration-150 ${
            isViewModified
              ? 'bg-[#1B1D1F] border-white/[0.16] text-[#ECEAE4] hover:bg-[#222528]'
              : 'bg-[#151718]/90 border-white/[0.08] text-[#8A8D8F] hover:text-[#ECEAE4] hover:bg-[#1B1D1F]'
          }`}
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>}

      {/* Minimal Floating Pill Above Bottom Nav when a Muscle is Tapped */}
      {!compact && selectedMuscle && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#1B1D1F] border border-white/[0.08] pointer-events-none">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: selectedStatus.color }}
          />
          <span className="text-[13px] font-medium text-[#ECEAE4] whitespace-nowrap">
            {selectedMuscle}
          </span>
          <span className="text-[12px] text-[#8A8D8F]">·</span>
          <span className="text-[12px] font-mono tabular-nums text-[#8A8D8F] whitespace-nowrap">
            {selectedSets} {selectedSets === 1 ? 'set' : 'sets'}
          </span>
        </div>
      )}
    </div>
  );
};

const ignoreMuscleSelection = () => {};

const CardioCard = ({ exercise, weight, started, onUpdate, onToggle, onRemove }) => {
  const activity = getCardioActivity(exercise.activityId);
  const data = exercise.cardio || emptyCardio();
  const estimate = estimateCardio(activity.id, data, weight);
  const distanceUnit = activity.unit === '100m' || activity.unit === '500m' ? 'm' : 'km';
  const inputStyle = 'w-full mt-1 px-2.5 py-2 rounded-xl bg-[#151718] border border-white/[0.07] text-[14px] text-[#ECEAE4] disabled:opacity-60';
  const field = (label, name, options = {}) => (
    <label className="text-[11px] text-[#A6A1B5] min-w-0">{label}
      <input className={inputStyle} aria-label={`${exercise.name} ${label}`} value={data[name] ?? ''}
        disabled={data.completed} onChange={(event) => onUpdate(exercise.id, name, event.target.value)} {...options} />
    </label>
  );
  return (
    <div className="p-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div><h3 className="text-[15px] font-semibold">{exercise.name}</h3><span className="text-[11px] text-[#AB98FF]">Cardio</span></div>
        <button type="button" onClick={onRemove} aria-label={`Remove ${exercise.name}`} className="p-2 text-[#8A8D8F] hover:text-[#C4746E]"><Trash2 size={16} /></button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {field('Time (min)', 'duration', { type: 'number', inputMode: 'decimal', min: '0.1', step: 'any' })}
        <label className="text-[11px] text-[#A6A1B5]">Effort
          <select aria-label={`${exercise.name} effort`} className={inputStyle} value={data.effort} disabled={data.completed}
            onChange={(event) => onUpdate(exercise.id, 'effort', event.target.value)}>
            <option value="easy">Easy</option><option value="moderate">Moderate</option><option value="vigorous">Vigorous</option>
          </select>
        </label>
        {activity.speedInput && field('Speed (km/h)', 'speed', { type: 'number', inputMode: 'decimal', min: '0', step: 'any', value: displaySpeed(data) })}
        {!activity.speedInput && activity.unit && field(`Pace (min/${activity.unit === '100m' ? '100 m' : '500 m'}, mm:ss)`, 'pace', { type: 'text', inputMode: 'text' })}
        {activity.unit && field(`Distance (${distanceUnit})`, 'distance', { type: 'number', inputMode: 'decimal', min: '0', step: 'any',
          value: data.pace || data.speed ? (estimate?.distanceKm == null ? '' : Math.round(estimate.distanceKm * (distanceUnit === 'm' ? 1000 : 1) * 100) / 100) : data.distance || '',
          disabled: data.completed || Boolean(data.pace || data.speed) })}
        {activity.incline && field('Incline (%)', 'incline', { type: 'number', inputMode: 'decimal', min: '0', max: '25', step: 'any' })}
      </div>
      {estimate && <div className="flex flex-wrap gap-2 text-[12px] text-[#D4CAFF]">
        {estimate.distanceKm != null && <span className="rounded-lg bg-[#29233D] px-2.5 py-1.5">{distanceUnit === 'm' ? `${Math.round(estimate.distanceKm * 1000)} m` : `${estimate.distanceKm.toFixed(2)} km`}</span>}
        {estimate.calories != null && <span className="rounded-lg bg-[#29233D] px-2.5 py-1.5">~{estimate.calories} kcal</span>}
      </div>}
      {started && <button type="button" onClick={onToggle} aria-pressed={Boolean(data.completed)}
        className={`w-full py-2 rounded-xl text-[13px] font-semibold ${data.completed ? 'bg-[#AB98FF] text-[#171222]' : 'bg-[#29233D] text-[#D4CAFF]'}`}>
        {data.completed ? 'Completed' : 'Complete cardio'}
      </button>}
    </div>
  );
};

const WorkoutRecap = ({ session, previous, figureUrl, customModelUrl, onDone, onDelete }) => {
  const recap = session.recap?.version === 2 ? session.recap : buildWorkoutRecap(session, previous);
  const lifted = getWorkoutMetrics(session.exercises).volume;
  const previousLifted = previous ? getWorkoutMetrics(previous.exercises).volume : null;
  const volumeChange = previousLifted == null ? null : roundWorkoutValue(lifted - previousLifted);
  const cardio = (session.exercises || []).filter((exercise) => exercise.type === 'cardio');
  return (
    <div className="space-y-4">
      <section className="p-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] space-y-4">
        <div>
          <div className="text-[12px] text-[#8A8D8F]">{formatWorkoutDate(session.date)}</div>
          <h2 className="font-hubot text-[23px] font-semibold">{session.splitName}</h2>
        </div>
        <MuscleMannequin3D compact dailyMuscleSets={recap.muscles}
          selectedMuscle={null} onSelectMuscle={ignoreMuscleSelection}
          defaultModelUrl={figureUrl} customModelUrl={customModelUrl} />
        <div className="grid grid-cols-2 gap-2 text-center">
          {[[ 'Sets', recap.sets ], [ 'Time', formatWorkoutDuration(recap.durationSeconds) ]].map(([label, value]) => (
            <div key={label} className="rounded-xl bg-[#151718] p-2">
              <div className="text-[11px] text-[#8A8D8F]">{label}</div>
              <div className="font-mono text-[13px] mt-1">{value}</div>
            </div>
          ))}
        </div>
        {recap.sets > 0 && <div className="flex items-center justify-between gap-2 text-[12px] text-[#8A8D8F]">
          <span>Total lifted</span><span className="font-mono text-[#B8B1C7]">{formatLifted(lifted)}
            {volumeChange != null && volumeChange !== 0 && <span className="ml-2" style={{ color: volumeChange > 0 ? '#79D79F' : '#8A8D8F' }}>
              {volumeChange > 0 ? '+' : '−'}{formatLifted(Math.abs(volumeChange))}</span>}</span>
        </div>}
        <div className="flex flex-wrap gap-2">
          {MUSCLE_GROUPS.filter((m) => recap.muscles[m] > 0).map((m) => (
            <span key={m} className="sable-muscle-chip">
              <i style={{ backgroundColor: getMuscleStatus(recap.muscles[m]).color }} />{m} · {recap.muscles[m]}
            </span>
          ))}
        </div>
      </section>
      {cardio.length > 0 && <section className="p-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] space-y-3">
        <h3 className="text-[16px] font-semibold">Cardio</h3>
        {cardio.map((entry, index) => <div key={entry.id || index} className="rounded-xl bg-[#151718] p-3">
          <div className="text-[14px] font-medium">{entry.name}</div>
          <div className="text-[12px] text-[#A6A1B5] mt-1">{entry.cardio.duration} min
            {entry.cardio.distanceKm != null ? ` · ${Number(entry.cardio.distanceKm).toFixed(2)} km` : ''}
            {entry.cardio.calories != null ? ` · ~${entry.cardio.calories} kcal` : ''}</div>
        </div>)}
      </section>}
      <section className="p-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] space-y-3">
        <h3 className="text-[16px] font-semibold">Progress</h3>
        {!recap.previousDate ? <p className="text-[12px] text-[#8A8D8F]">First session of this workout</p>
          : recap.improvements.length === 0 ? <p className="text-[12px] text-[#8A8D8F]">No increases from the previous session</p>
          : recap.improvements.map((ex) => (
            <div key={ex.name} className="flex items-center justify-between gap-3 text-[14px]">
              <span>{ex.name}</span><span className="text-[#79D79F] font-mono whitespace-nowrap">+{ex.delta} {ex.unit}</span>
            </div>
          ))}
      </section>
      <button type="button" onClick={onDone} className="w-full py-3.5 rounded-2xl bg-[#C4B6FF] text-[#0E0F10] font-semibold">Done</button>
      {onDelete && <button type="button" onClick={onDelete} className="w-full py-2 text-[12px] text-[#C4746E]">Delete workout record</button>}
    </div>
  );
};

const WorkoutCalendar = ({ sessions, onOpen }) => {
  const latest = [...sessions].sort((a, b) => new Date(b.date) - new Date(a.date))[0];
  const initial = latest ? new Date(latest.date) : new Date();
  const [month, setMonth] = useState(() => new Date(initial.getFullYear(), initial.getMonth(), 1));
  const [selected, setSelected] = useState(() => getLocalDayKey(initial));
  const byDay = {};
  sessions.forEach((session) => {
    const day = getLocalDayKey(session.date);
    if (day) (byDay[day] ||= []).push(session);
  });
  const offset = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const moveMonth = (amount) => {
    const next = new Date(month.getFullYear(), month.getMonth() + amount, 1);
    setMonth(next);
    setSelected(getLocalDayKey(next));
  };
  return (
    <section className="p-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] space-y-3">
      <h2 className="text-[16px] font-semibold">Past workouts</h2>
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => moveMonth(-1)} aria-label="Previous month" className="p-2"><ChevronLeft size={18} /></button>
        <span className="text-[14px] font-medium">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
        <button type="button" onClick={() => moveMonth(1)} aria-label="Next month" className="p-2"><ChevronRight size={18} /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, i) => <span key={i} className="text-[11px] text-[#8A8D8F]">{day}</span>)}
        {Array.from({ length: offset }, (_, i) => <span key={'empty-' + i} />)}
        {Array.from({ length: days }, (_, i) => {
          const key = getLocalDayKey(new Date(month.getFullYear(), month.getMonth(), i + 1));
          return (
            <button key={key} type="button" onClick={() => setSelected(key)} aria-pressed={key === selected}
              aria-label={key + (byDay[key] ? ', ' + byDay[key].length + ' workouts' : '')}
              className={`relative h-9 rounded-lg text-[13px] ${key === selected ? 'bg-[#C4B6FF] text-[#172019]' : 'text-[#ECEAE4]'}`}>
              {i + 1}
              {byDay[key] && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#AB98FF]" />}
            </button>
          );
        })}
      </div>
      <div className="space-y-2">
        {(byDay[selected] || []).length === 0 && <p className="text-[12px] text-[#8A8D8F]">No workouts on this date</p>}
        {[...(byDay[selected] || [])].sort((a, b) => new Date(b.date) - new Date(a.date)).map((session) => {
          const metrics = session.recap || getWorkoutMetrics(session.exercises);
          return (
            <button key={session.id} type="button" onClick={() => onOpen(session.id)}
              className="w-full flex items-center justify-between text-left p-3 rounded-xl bg-[#151718] border border-white/[0.06]">
              <span><span className="block text-[14px] font-medium">{session.splitName}</span>
                <span className="block text-[12px] text-[#8A8D8F]">{formatWorkoutDate(session.date)} · {metrics.sets} sets
                  {summarizeCardio(session.exercises).count ? ` · ${summarizeCardio(session.exercises).minutes} min cardio` : ''}</span></span>
              <ChevronRight size={16} />
            </button>
          );
        })}
      </div>
    </section>
  );
};

// ============================================================================
// CUSTOM RECHARTS TOOLTIP (Matte Dark Minimal)
// ============================================================================
const MatteChartTooltip = ({ active, payload, label, unit }) => {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="px-3 py-1.5 rounded-xl bg-[#222528] border border-white/[0.08] text-[12px]">
      <div className="text-[#8A8D8F] mb-0.5">{label}</div>
      <div className="font-mono tabular-nums font-medium text-[#ECEAE4]">
        {payload[0].value} {unit}
      </div>
    </div>
  );
};

// ============================================================================
// SHARED GLOBAL STYLES (Typography, Matte Noise Texture, Input Polish)
// ============================================================================
const SableGlobalStyles = () => (
  <style>{`

    body {
      font-family: 'Commissioner', -apple-system, BlinkMacSystemFont, sans-serif;
      background-color: #0E0F10;
      color: #ECEAE4;
      margin: 0;
      -webkit-font-smoothing: antialiased;
    }
    .font-hubot {
      font-family: 'Hubot Sans', 'Commissioner', sans-serif;
    }
    .font-mono {
      font-family: 'Source Code Pro', ui-monospace, monospace;
    }
    .sable-grain {
      background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.035'/%3E%3C/svg%3E");
    }

    .sable-app {
      --sable-grain: url("data:image/svg+xml,%3Csvg viewBox='0 0 160 160' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.82' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)' opacity='.11'/%3E%3C/svg%3E");
      background-image: var(--sable-grain), radial-gradient(ellipse at 50% 0%, #242034, #0e0f14 68%);
      background-size: 160px 160px, cover;
    }
    .sable-app [class*="bg-[#1B1D1F]"], .sable-app [class*="bg-[#151718]"],
    .sable-app [class*="bg-[#222528]"] {
      background-image: var(--sable-grain), linear-gradient(150deg, rgba(255,255,255,.045), rgba(0,0,0,.08));
      background-size: 160px 160px, cover;
      box-shadow: inset 0 1px 0 rgba(255,255,255,.035);
    }
    .sable-frame:not(.pointer-events-none) {
      background-image: var(--sable-grain), linear-gradient(180deg, #1d192a 0%, #14121c 38%, #0e0f14 100%);
      background-size: 160px 160px, cover;
    }
    .sable-header { isolation: isolate; }
    .sable-header::before {
      content: ''; position: absolute; inset: 0 0 -14px; z-index: -1; pointer-events: none;
      background: linear-gradient(180deg, rgba(13,16,15,.70), transparent);
    }
    .nyx-cardio-meter {
      display: inline-flex; align-items: center; gap: 7px; padding: 5px 11px 5px 6px;
      border: 1px solid rgba(190,173,255,.22); border-radius: 15px; text-align: left;
      background: var(--sable-grain), linear-gradient(140deg, rgba(48,40,70,.94), rgba(23,20,34,.94));
      box-shadow: inset 0 1px 0 rgba(255,255,255,.07), 0 4px 14px rgba(0,0,0,.18);
      backdrop-filter: blur(12px);
    }
    .nyx-cardio-anchor {
      position: fixed; z-index: 30; top: calc(env(safe-area-inset-top, 0px) + 64px);
      left: max(20px, calc((100vw - 430px) / 2 + 16px)); pointer-events: auto;
    }
    .nyx-heart-meter { width: 34px; height: 34px; flex: none; filter: drop-shadow(0 0 5px rgba(171,152,255,.22)); }
    .nyx-heatmap-key {
      position: fixed; bottom: 98px; left: max(20px, calc((100vw - 430px) / 2 + 16px)); z-index: 25;
      display: flex; align-items: center; gap: 8px; border-radius: 12px; padding: 6px 9px;
      color: #d5cfe5; font-size: 10px; background: rgba(25,22,36,.86);
      border: 1px solid rgba(190,173,255,.16); backdrop-filter: blur(10px);
    }
    .nyx-heatmap-key i { width: 7px; height: 7px; border-radius: 50%; }
    .sable-nav {
      background-color: #201d2b; border-color: rgba(190,173,255,.18);
      box-shadow: 0 12px 38px rgba(0,0,0,.42), inset 0 1px 0 rgba(255,255,255,.08);
      padding: 6px; gap: 3px;
    }
    .sable-nav button { min-height: 42px; }
    .sable-nav button[aria-current="page"] {
      background-color: #c4b6ff; color: #21173d;
      background-image: linear-gradient(145deg, #e1d9ff, #ab98ff);
      box-shadow: inset 0 1px 0 rgba(255,255,255,.48), 0 2px 8px rgba(0,0,0,.2);
    }
    .sable-stage-controls button {
      background-color: rgba(31,27,43,.86); border-color: rgba(190,173,255,.18);
      backdrop-filter: blur(12px); box-shadow: inset 0 1px 0 rgba(255,255,255,.06), 0 4px 12px rgba(0,0,0,.2);
    }
    .sable-stage-controls { right: max(20px, calc((100vw - 430px) / 2 + 16px)); }
    .sable-app button:focus-visible, .sable-app input:focus-visible, .sable-app select:focus-visible {
      outline: 2px solid #ab98ff; outline-offset: 2px;
    }
    .sable-app input { caret-color: #c4b6ff; accent-color: #ab98ff; }
    .sable-app input:focus, .sable-app select:focus {
      border-color: rgba(171,152,255,.55);
    }
    .sable-app button:not(:disabled) { -webkit-tap-highlight-color: rgba(171,152,255,.16); }
    .sable-compact-figure { position: relative; width: 100%; height: 270px; border-radius: 15px; }
    .sable-compact-views { position: absolute; right: 8px; bottom: 8px; display: flex; gap: 4px; }
    .sable-compact-views button { padding: 5px 9px; border: 1px solid #443a5e; border-radius: 9px; background: #211c30; color: #d4caff; font-size: 11px; }
    .sable-muscle-chip { display: inline-flex; align-items: center; gap: 6px; border-radius: 99px; padding: 5px 9px; background: #171421; color: #d9d4e8; font-size: 11px; }
    .sable-muscle-chip i { width: 8px; height: 8px; border-radius: 50%; }
    @supports (height: 100dvh) {
      .sable-app, .sable-frame { min-height: 100dvh; }
      .sable-nav { bottom: max(20px, env(safe-area-inset-bottom)); }
      .sable-stage-controls { bottom: calc(96px + env(safe-area-inset-bottom)); }
    }
    @media (prefers-reduced-motion: reduce) {
      .sable-app *, .sable-app *::before, .sable-app *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
    }

    input[type="number"]::-webkit-outer-spin-button,
    input[type="number"]::-webkit-inner-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }
    input[type="number"] {
      -moz-appearance: textfield;
    }
    .no-scrollbar::-webkit-scrollbar {
      display: none;
    }
    .no-scrollbar {
      -ms-overflow-style: none;
      scrollbar-width: none;
    }
  `}</style>
);

// ============================================================================
// ONBOARDING & EDIT PROFILE FORM (Sable Matte Dark)
// ============================================================================
const NyxMark = ({ size = 40 }) => (
  <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
    <rect width="512" height="512" rx="108" fill="#14111f" />
    <circle cx="256" cy="256" r="190" fill="none" stroke="#302842" strokeWidth="3" />
    <path d="M138 361V151H196L318 292V151H374V361H318L194 218V361Z" fill="#ab98ff" />
    <path d="M196 151 318 292V361L194 218V151Z" fill="#d4caff" />
    <defs><mask id="nyx-crescent"><circle cx="404" cy="139" r="42" fill="white" /><circle cx="418" cy="126" r="39" fill="black" /></mask></defs>
    <circle cx="404" cy="139" r="42" fill="#d4caff" mask="url(#nyx-crescent)" />
  </svg>
);

const ProfileSetupForm = ({ initialValues, mode = 'onboarding', onSubmit, onCancel }) => {
  const [name, setName] = useState(initialValues?.name || '');
  const [age, setAge] = useState(
    initialValues?.age !== undefined && initialValues?.age !== null && initialValues?.age !== ''
      ? String(initialValues.age)
      : ''
  );
  const [height, setHeight] = useState(
    initialValues?.height !== undefined &&
      initialValues?.height !== null &&
      initialValues?.height !== ''
      ? String(initialValues.height)
      : ''
  );
  const [weight, setWeight] = useState(
    initialValues?.weight !== undefined &&
      initialValues?.weight !== null &&
      initialValues?.weight !== ''
      ? String(initialValues.weight)
      : ''
  );
  const [goal, setGoal] = useState(initialValues?.goal || '');
  const [error, setError] = useState('');
  const [goalMenuOpen, setGoalMenuOpen] = useState(false);
  const goalDropdownRef = useRef(null);

  const selectedGoal = FITNESS_GOALS.find((g) => g.id === goal) || null;

  // Close the goal dropdown on outside tap or Escape key
  useEffect(() => {
    if (!goalMenuOpen) return undefined;
    const handleOutsideClick = (e) => {
      if (goalDropdownRef.current && !goalDropdownRef.current.contains(e.target)) {
        setGoalMenuOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setGoalMenuOpen(false);
    };
    document.addEventListener('pointerdown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [goalMenuOpen]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const ageNum = Number(age);
    const heightNum = Number(height);
    const weightNum = Number(weight);

    if (!trimmedName) {
      setError('Enter your name');
      return;
    }
    if (!Number.isFinite(ageNum) || ageNum < 10 || ageNum > 120) {
      setError('Enter a valid age (10–120)');
      return;
    }
    if (!Number.isFinite(heightNum) || heightNum < 80 || heightNum > 260) {
      setError('Enter height in cm (80–260)');
      return;
    }
    if (!Number.isFinite(weightNum) || weightNum < 25 || weightNum > 400) {
      setError('Enter weight in kg (25–400)');
      return;
    }
    if (!FITNESS_GOALS.some((g) => g.id === goal)) {
      setError('Select a goal');
      return;
    }

    setError('');
    onSubmit({
      name: trimmedName,
      age: ageNum,
      height: heightNum,
      weight: weightNum,
      goal,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col flex-1 justify-between gap-6">
      <div className="space-y-5">
        {/* Header */}
        {mode === 'onboarding' ? (
          <div className="space-y-1.5 pt-2">
            <div className="flex items-center gap-2.5 text-[15px] font-semibold tracking-wide text-[#E4DFFF]">
              <NyxMark size={36} /> NYX <span className="text-[10px] tracking-[0.22em] text-[#AB98FF]">FITNESS</span>
            </div>
            <h1 className="font-hubot text-[28px] leading-[34px] font-semibold tracking-tight text-[#ECEAE4]">
              About you
            </h1>
            <p className="text-[13px] text-[#8A8D8F]">
              Stored privately on this device
            </p>
          </div>
        ) : (
          <div className="flex items-center justify-between">
            <h3 className="font-hubot text-[17px] font-semibold text-[#ECEAE4]">
              Edit Profile
            </h3>
            <button
              type="button"
              onClick={onCancel}
              className="w-8 h-8 rounded-full bg-[#1B1D1F] flex items-center justify-center text-[#8A8D8F]"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Name */}
        <div className="space-y-1.5">
          <label className="block text-[12px] font-medium text-[#8A8D8F] px-0.5">
            Name
          </label>
          <input
            type="text"
            autoComplete="given-name"
            aria-label="Name"
                value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError('');
            }}
            className="w-full px-4 py-3 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] text-[14px] text-[#ECEAE4] focus:outline-none focus:border-white/[0.16] transition-colors"
          />
        </div>

        {/* Age / Height / Weight */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[#8A8D8F] px-0.5">
              Age
            </label>
            <div className="relative">
              <input
                type="number"
                inputMode="numeric"
                min="10"
                max="120"
                aria-label="Age"
                value={age}
                onChange={(e) => {
                  setAge(e.target.value);
                  if (error) setError('');
                }}
                className="w-full pl-3 pr-7 py-3 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] font-mono tabular-nums text-[15px] text-[#ECEAE4] focus:outline-none focus:border-white/[0.16] transition-colors"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[#8A8D8F] px-0.5">
              Height (cm)
            </label>
            <div className="relative">
              <input
                type="number"
                inputMode="decimal"
                step="0.5"
                min="80"
                max="260"
                aria-label="Height in cm"
                value={height}
                onChange={(e) => {
                  setHeight(e.target.value);
                  if (error) setError('');
                }}
                className="w-full pl-3 pr-8 py-3 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] font-mono tabular-nums text-[15px] text-[#ECEAE4] focus:outline-none focus:border-white/[0.16] transition-colors"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[#8A8D8F] px-0.5">
              Weight (kg)
            </label>
            <div className="relative">
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                min="25"
                max="400"
                aria-label="Weight in kg"
                value={weight}
                onChange={(e) => {
                  setWeight(e.target.value);
                  if (error) setError('');
                }}
                className="w-full pl-3 pr-7 py-3 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] font-mono tabular-nums text-[15px] text-[#ECEAE4] focus:outline-none focus:border-white/[0.16] transition-colors"
              />
            </div>
          </div>
        </div>

        {/* Purpose / Goal Dropdown */}
        <div className="space-y-1.5" ref={goalDropdownRef}>
          <label className="block text-[12px] font-medium text-[#8A8D8F] px-0.5">
            Goal
          </label>
          <button
            type="button"
            onClick={() => setGoalMenuOpen((open) => !open)}
            aria-haspopup="listbox"
            aria-expanded={goalMenuOpen}
            className={`w-full px-4 py-3 rounded-2xl bg-[#1B1D1F] border flex items-center justify-between gap-3 text-left transition-colors duration-150 ${
              goalMenuOpen
                ? 'border-white/[0.16]'
                : 'border-white/[0.06] hover:bg-[#222528]'
            }`}
          >
            <div className="min-w-0">
              <div
                className={`text-[14px] truncate ${
                  selectedGoal ? 'text-[#ECEAE4] font-medium' : 'text-[#8A8D8F]/60'
                }`}
              >
                {selectedGoal ? selectedGoal.label : 'Select a goal'}
              </div>
              {selectedGoal && (
                <div className="text-[11px] text-[#8A8D8F] truncate mt-0.5">
                  {selectedGoal.note}
                </div>
              )}
            </div>
            <ChevronDown
              className={`w-4 h-4 text-[#8A8D8F] shrink-0 transition-transform duration-150 ${
                goalMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {goalMenuOpen && (
            <div
              role="listbox"
              aria-label="Fitness goal"
              className="rounded-2xl bg-[#1B1D1F] border border-white/[0.08] overflow-hidden divide-y divide-white/[0.05]"
            >
              {FITNESS_GOALS.map((item) => {
                const isSelected = goal === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setGoal(item.id);
                      setGoalMenuOpen(false);
                      if (error) setError('');
                    }}
                    className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors duration-150 ${
                      isSelected ? 'bg-[#29233D]/75' : 'hover:bg-[#222528]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-[#ECEAE4] truncate">
                        {item.label}
                      </div>
                      <div
                        className={`text-[12px] truncate mt-0.5 ${
                          isSelected ? 'text-[#D4CAFF]/80' : 'text-[#8A8D8F]'
                        }`}
                      >
                        {item.note}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 text-[#AB98FF] shrink-0 stroke-[2.5]" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Validation + Primary Action */}
      <div className="space-y-2.5 pt-1">
        {error && (
          <div className="text-[12px] text-[#C4746E] text-center">
            {error}
          </div>
        )}
        <button
          type="submit"
          className="w-full py-3.5 rounded-2xl bg-[#C4B6FF] text-[#0E0F10] text-[14px] font-semibold hover:bg-[#D9D0FF] transition-colors"
        >
          {mode === 'onboarding' ? 'Start Tracking' : 'Save Profile'}
        </button>
      </div>
    </form>
  );
};

// ============================================================================
// MAIN APPLICATION: SABLE
// ============================================================================
export default function App() {
  // On-Device Local Data (Stored in browser/phone localStorage)
  const [appData, setAppData] = useState(() => loadLocalData());
  const hasWarnedStorageRef = useRef(false);

  // Navigation & UI State
  const [activeTab, setActiveTab] = useState('home');
  const [selectedMuscle, setSelectedMuscle] = useState(null);
  const [toastMsg, setToastMsg] = useState('');
  const [bundledModelUrl, setBundledModelUrl] = useState(null);
  const [bundledModelName, setBundledModelName] = useState('');
  const [customModelUrl, setCustomModelUrl] = useState(null);
  const [customModelName, setCustomModelName] = useState('');
  const [isDraggingModel, setIsDraggingModel] = useState(false);

  // Workout Logger State (null = saved workouts list view)
  const savedWorkout = appData.activeWorkout;
  const restoredWorkout = savedWorkout && Array.isArray(savedWorkout.exercises) &&
    appData.splits.some((split) => split.id === savedWorkout.splitId) &&
    typeof savedWorkout.startedAt === 'string' &&
    Number.isFinite(new Date(savedWorkout.startedAt).getTime()) ? savedWorkout : null;
  const [activeSplitId, setActiveSplitId] = useState(() => restoredWorkout?.splitId || null);
  const [draftExercises, setDraftExercises] = useState(() => restoredWorkout?.exercises || []);
  const [workoutStartedAt, setWorkoutStartedAt] = useState(() => restoredWorkout?.startedAt || null);
  const [recapSessionId, setRecapSessionId] = useState(null);
  const [recapFromHistory, setRecapFromHistory] = useState(false);

  // Stats State
  const [selectedExerciseName, setSelectedExerciseName] = useState('');
  const [chartMetric, setChartMetric] = useState('volume');

  // Bottom Sheets
  const [showWeightSheet, setShowWeightSheet] = useState(false);
  const [weightInput, setWeightInput] = useState('');
  const [showNewSplitSheet, setShowNewSplitSheet] = useState(false);
  const [newSplitName, setNewSplitName] = useState('');
  const [newSplitKind, setNewSplitKind] = useState('strength');
  const [newCardioActivity, setNewCardioActivity] = useState('walking');
  const [showAddCardioSheet, setShowAddCardioSheet] = useState(false);
  const [showRenameSplitSheet, setShowRenameSplitSheet] = useState(false);
  const [renameSplitInput, setRenameSplitInput] = useState('');
  const [showAddExerciseSheet, setShowAddExerciseSheet] = useState(false);
  const [newExName, setNewExName] = useState('');
  const [manualExMuscle, setManualExMuscle] = useState(null);
  const [showResetSheet, setShowResetSheet] = useState(() => new URLSearchParams(window.location.search).get('install') === '1');
  const [showProfileSheet, setShowProfileSheet] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [installed, setInstalled] = useState(() =>
    window.matchMedia('(display-mode: standalone)').matches || Boolean(window.navigator.standalone));
  const [reminderTime, setReminderTime] = useState(appData.reminder?.time || '');
  const reminderInFlightRef = useRef(false);

  const detectedExMuscle = useMemo(
    () => inferMuscleFromExerciseName(newExName),
    [newExName]
  );
  const resolvedExMuscle = manualExMuscle || detectedExMuscle || null;

  const fileInputRef = useRef(null);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 2200);
  }, []);

  useEffect(() => {
    const onPrompt = (event) => { event.preventDefault(); setInstallPrompt(event); };
    const onInstalled = () => { setInstalled(true); setInstallPrompt(null); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) {
    showToast('Use your browser menu to install NYX');
      return;
    }
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice?.outcome === 'accepted') setInstalled(true);
    setInstallPrompt(null);
  };

  const handleReminderToggle = async () => {
    if (appData.reminder?.enabled) {
      setAppData((prev) => ({ ...prev, reminder: { ...prev.reminder, enabled: false } }));
      return;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(reminderTime)) {
      showToast('Choose a reminder time');
      return;
    }
    if (Capacitor.isNativePlatform()) {
      try {
        const permission = await LocalNotifications.requestPermissions();
        if (permission.display !== 'granted') { showToast('Notification permission was not granted'); return; }
        setAppData((prev) => ({ ...prev, reminder: { ...prev.reminder, enabled: true, time: reminderTime } }));
        showToast('Workout reminders enabled');
      } catch { showToast('Could not enable notifications'); }
      return;
    }
    if (!window.isSecureContext || !('Notification' in window) || !('serviceWorker' in navigator)) {
      showToast('Notifications require the HTTPS installed app');
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') { showToast('Notification permission was not granted'); return; }
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration?.active) { showToast('Install the production app to use reminders'); return; }
      setAppData((prev) => ({ ...prev, reminder: { ...prev.reminder, enabled: true, time: reminderTime } }));
      showToast('Workout reminders enabled');
    } catch {
      showToast('Could not enable notifications');
    }
  };

  // --------------------------------------------------------------------------
  // PERSIST ALL CHANGES LOCALLY ON DEVICE (Plus Multi-Tab Sync)
  // --------------------------------------------------------------------------
  useLayoutEffect(() => {
    const activeWorkout = workoutStartedAt && activeSplitId
      ? { splitId: activeSplitId, startedAt: workoutStartedAt, exercises: draftExercises }
      : null;
    const ok = saveLocalData({ ...appData, activeWorkout });
    if (!ok && !hasWarnedStorageRef.current) {
      hasWarnedStorageRef.current = true;
      showToast('Device storage is full or restricted');
    }
  }, [appData, workoutStartedAt, activeSplitId, draftExercises, showToast]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleStorageSync = (e) => {
      if (e.key === STORAGE_KEY) {
        setAppData(loadLocalData());
      }
    };
    window.addEventListener('storage', handleStorageSync);
    return () => window.removeEventListener('storage', handleStorageSync);
  }, []);

  // Auto-load bundled default .glb asset or standalone embedded GLB if present
  useEffect(() => {
    let active = true;
    let resolvedUrl = null;
    resolveBundledDefaultModel().then((resolved) => {
      if (!active) { if (resolved?.url?.startsWith('blob:')) URL.revokeObjectURL(resolved.url); return; }
      if (!resolved) return;
      resolvedUrl = resolved.url;
      setBundledModelUrl(resolved.url);
      setBundledModelName(resolved.name);
    });
    return () => {
      active = false;
      if (resolvedUrl) URL.revokeObjectURL(resolvedUrl);
    };
  }, []);

  // Restore persisted custom .glb model from IndexedDB on launch
  useEffect(() => {
    let active = true;
    let restoredUrl = null;
    loadCustomModelFromDB().then((record) => {
      if (!active || !record || !record.buffer) return;
      try {
        const blob = new Blob([record.buffer], { type: 'model/gltf-binary' });
        restoredUrl = URL.createObjectURL(blob);
        setCustomModelUrl(restoredUrl);
        setCustomModelName(record.name || 'Custom model.glb');
      } catch (err) {
        console.error('Failed to restore custom 3D model URL:', err);
      }
    });
    return () => {
      active = false;
      if (restoredUrl) URL.revokeObjectURL(restoredUrl);
    };
  }, []);

  // Populate active workout draft whenever the selected workout changes
  useEffect(() => {
    if (!activeSplitId) {
      setDraftExercises([]);
      return;
    }
    const split = appData.splits.find((s) => s.id === activeSplitId);
    if (!split) {
      setActiveSplitId(null);
      setDraftExercises([]);
      return;
    }
    setDraftExercises((prevDraft) => buildWorkoutDraft(split, appData.sessions, prevDraft));
  }, [activeSplitId, appData.splits, appData.sessions]);

  // Derived Metrics — Weeks start at Week 1 from first launch date
  const [localDayKey, setLocalDayKey] = useState(() => getLocalDayKey(new Date()));
  const weekInfo = useMemo(
    () => getWeekInfo(appData.startedAt),
    [appData.startedAt, localDayKey]
  );

  const latestWeight = useMemo(() => {
    if (!appData.weightLogs || appData.weightLogs.length === 0) return null;
    const sorted = [...appData.weightLogs].sort(
      (a, b) => new Date(a.date) - new Date(b.date)
    );
    return sorted[sorted.length - 1].weight;
  }, [appData.weightLogs]);

  useEffect(() => {
    let timer;
    const refreshDay = () => {
      const now = new Date();
      setLocalDayKey(getLocalDayKey(now));
      window.clearTimeout(timer);
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = window.setTimeout(refreshDay, Math.max(1000, nextMidnight.getTime() - now.getTime() + 50));
    };
    refreshDay();
    window.addEventListener('focus', refreshDay);
    document.addEventListener('visibilitychange', refreshDay);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refreshDay);
      document.removeEventListener('visibilitychange', refreshDay);
    };
  }, []);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      const syncNativeReminder = async () => {
        await LocalNotifications.cancel({ notifications: [{ id: 801 }] });
        if (!appData.reminder?.enabled || !/^([01]\d|2[0-3]):[0-5]\d$/.test(appData.reminder.time || '')) return;
        const [hour, minute] = appData.reminder.time.split(':').map(Number);
        await LocalNotifications.schedule({ notifications: [{
          id: 801, title: 'Workout reminder', body: 'Your workout is ready when you are.',
          schedule: { on: { hour, minute }, repeats: true },
        }] });
      };
      syncNativeReminder().catch((error) => console.warn('Could not schedule reminder', error));
      return undefined;
    }
    const checkReminder = async () => {
      const now = new Date();
      if (reminderInFlightRef.current || !isReminderDue(appData.reminder, appData.sessions, now)) return;
      reminderInFlightRef.current = true;
      try {
        if (await showSableNotification()) {
          const day = getLocalDayKey(now);
          setAppData((prev) => ({ ...prev, reminder: { ...prev.reminder, lastNotifiedDay: day } }));
        }
      } catch (error) {
        console.warn('Workout reminder could not be shown', error);
      } finally {
        reminderInFlightRef.current = false;
      }
    };
    checkReminder();
    const interval = window.setInterval(checkReminder, 30000);
    document.addEventListener('visibilitychange', checkReminder);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', checkReminder);
    };
  }, [appData.reminder, appData.sessions]);

  const figureMuscles = useMemo(
    () => getFigureMuscleDay(appData.sessions, draftExercises, localDayKey, Boolean(workoutStartedAt)),
    [appData.sessions, draftExercises, localDayKey, workoutStartedAt]
  );
  const dailyMuscleSets = figureMuscles.counts;
  const cardioProgress = useMemo(() => {
    const sessions = workoutStartedAt ? [...appData.sessions, { date: new Date().toISOString(),
      exercises: draftExercises.filter((ex) => ex.type === 'cardio' && ex.cardio?.completed) }] : appData.sessions;
    return cardioGoal(appData.profile, latestWeight || appData.profile?.startingWeight, sessions);
  }, [appData.profile, latestWeight, appData.sessions, draftExercises, workoutStartedAt, localDayKey]);
  const [showCardioInfo, setShowCardioInfo] = useState(false);

  const weeklyStats = useMemo(() => {
    const sessions = appData.sessions.filter((session) => {
      const time = new Date(session.date).getTime();
      return time >= weekInfo.weekStart.getTime() && time <= Date.now();
    });
    const metrics = getWorkoutMetrics(sessions.flatMap((session) => session.exercises || []));
    return { ...metrics, workouts: sessions.length, cardio: summarizeCardio(sessions.flatMap((session) => session.exercises || [])) };
  }, [appData.sessions, weekInfo.weekStart]);

  // All unique exercise names across history for Stats selector
  const allExerciseNames = useMemo(() => {
    const set = new Set();
    appData.sessions.forEach((s) => s.exercises.forEach((e) => { if (e.type !== 'cardio') set.add(e.name); }));
    appData.splits.forEach((sp) => sp.exercises.forEach((e) => { if (e.type !== 'cardio') set.add(e.name); }));
    return Array.from(set);
  }, [appData.sessions, appData.splits]);

  useEffect(() => {
    if (selectedExerciseName && !allExerciseNames.includes(selectedExerciseName)) {
      setSelectedExerciseName('');
      setChartMetric('volume');
    }
  }, [allExerciseNames, selectedExerciseName]);

  const exerciseChartData = useMemo(() => {
    const key = workoutExerciseKey(selectedExerciseName);
    return [...appData.sessions].sort((a, b) => new Date(a.date) - new Date(b.date))
      .flatMap((session) => {
        const totals = getWorkoutMetrics(session.exercises);
        if (!selectedExerciseName) return totals.sets ? [{ date: formatShortDate(session.date), volume: totals.volume }] : [];
        const metric = totals.byExercise[key];
        return metric ? [{ date: formatShortDate(session.date), weight: metric.bestWeight,
          reps: metric.reps, volume: roundWorkoutValue(metric.volume) }] : [];
      });
  }, [appData.sessions, selectedExerciseName]);

  // Body Weight Trajectory Series
  const weightChartData = useMemo(() => {
    return [...appData.weightLogs]
      .sort((a, b) => new Date(a.date) - new Date(b.date))
      .map((entry) => ({
        date: formatShortDate(entry.date),
        weight: Number(entry.weight),
      }));
  }, [appData.weightLogs]);

  // ============================================================================
  // WORKOUT & DATA ACTIONS (Saved Locally On Device)
  // ============================================================================
  const updateDraftSet = (exIdx, setIdx, field, value) => {
    setDraftExercises((prev) =>
      prev.map((ex, i) => {
        if (i !== exIdx) return ex;
        return {
          ...ex,
          sets: ex.sets.map((st, j) => (j === setIdx ? { ...st, [field]: value } : st)),
        };
      })
    );
  };

  const updateCardio = (exId, field, value) => {
    setDraftExercises((prev) => prev.map((ex) => ex.id === exId
      ? { ...ex, cardio: { ...ex.cardio,
        ...((field === 'pace' || field === 'speed') && value ? { distance: '' } : {}),
        ...(field === 'speed' ? { pace: '', distance: '' } : {}),
        ...(field === 'distance' && value ? { pace: '', speed: '' } : {}), [field]: value } } : ex));
  };

  const toggleCardioComplete = (ex) => {
    if (!workoutStartedAt) return;
    if (!ex.cardio?.completed && !validCardio(ex.cardio, ex.activityId)) {
      showToast('Enter a valid duration and metrics');
      return;
    }
    updateCardio(ex.id, 'completed', !ex.cardio?.completed);
  };

  const handleAddCardio = () => {
    if (!activeSplitId) return;
    const exercise = makeCardioExercise(newCardioActivity);
    setAppData((prev) => ({ ...prev, splits: prev.splits.map((sp) => sp.id === activeSplitId
      ? { ...sp, exercises: [...(sp.exercises || []), exercise] } : sp) }));
    setShowAddCardioSheet(false);
    showToast(`Added ${exercise.name}`);
  };

  const toggleSetComplete = (exIdx, setIdx) => {
    if (!workoutStartedAt) return;
    const targetSet = draftExercises[exIdx]?.sets?.[setIdx];
    if (!targetSet || targetSet.reps === '' ||
        !Number.isFinite(Number(targetSet.weight)) || Number(targetSet.weight) < 0 ||
        !Number.isInteger(Number(targetSet.reps)) || Number(targetSet.reps) < 1) {
      showToast('Enter valid weight and reps');
      return;
    }
    const willComplete = targetSet ? !targetSet.completed : false;
    const completedAt = willComplete ? new Date().toISOString() : null;
    setDraftExercises((prev) =>
      prev.map((ex, i) => {
        if (i !== exIdx) return ex;
        return {
          ...ex,
          sets: ex.sets.map((st, j) => {
            if (j !== setIdx) return st;
            return { ...st, completed: !st.completed, completedAt };
          }),
        };
      })
    );
  };

  const addSetToExercise = (exIdx, duplicateFirst = false) => {
    setDraftExercises((prev) =>
      prev.map((ex, i) => {
        if (i !== exIdx) return ex;
        const firstSet = ex.sets[0] || { weight: '', reps: '' };
        return {
          ...ex,
          sets: [
            ...ex.sets,
            {
              id: `${ex.id}-s-${Date.now()}-${ex.sets.length}`,
              weight: duplicateFirst ? firstSet.weight : '',
              reps: duplicateFirst ? firstSet.reps : '',
              completed: false,
            },
          ],
        };
      })
    );
  };

  const removeSetFromExercise = (exIdx, setIdx) => {
    setDraftExercises((prev) =>
      prev.map((ex, i) => {
        if (i !== exIdx || ex.sets.length <= 1) return ex;
        return {
          ...ex,
          sets: ex.sets.filter((_, j) => j !== setIdx),
        };
      })
    );
  };

  const removeExerciseFromSplit = (exId) => {
    if (!activeSplitId) return;
    setDraftExercises((prev) => prev.filter((ex) => ex.id !== exId));
    setAppData((prev) => ({
      ...prev,
      splits: prev.splits.map((sp) =>
        sp.id === activeSplitId
          ? { ...sp, exercises: (sp.exercises || []).filter((e) => e.id !== exId) }
          : sp
      ),
    }));
  };

  const updateExerciseMuscle = (exId, nextMuscle) => {
    if (!activeSplitId) return;
    setDraftExercises((prev) =>
      prev.map((ex) => (ex.id === exId ? { ...ex, muscle: nextMuscle } : ex))
    );
    setAppData((prev) => ({
      ...prev,
      splits: prev.splits.map((sp) =>
        sp.id === activeSplitId
          ? {
              ...sp,
              exercises: (sp.exercises || []).map((e) =>
                e.id === exId ? { ...e, muscle: nextMuscle } : e
              ),
            }
          : sp
      ),
    }));
  };

  const handleAddExercise = () => {
    const trimmed = newExName.trim();
    if (!trimmed || !activeSplitId || !resolvedExMuscle) return;

    const newExercise = {
      id: `ex-${Date.now()}`,
      name: trimmed,
      muscle: resolvedExMuscle,
      sets: [
        { weight: '', reps: '' },
      ],
    };

    setNewExName('');
    setManualExMuscle(null);
    setShowAddExerciseSheet(false);

    setAppData((prev) => ({
      ...prev,
      splits: prev.splits.map((sp) =>
        sp.id === activeSplitId
          ? { ...sp, exercises: [...(sp.exercises || []), newExercise] }
          : sp
      ),
    }));
    showToast(`Added ${trimmed} · ${resolvedExMuscle}`);
  };

  const handleCreateSplit = () => {
    const trimmed = newSplitName.trim() || (newSplitKind === 'cardio' ? getCardioActivity(newCardioActivity).name : '');
    if (!trimmed) return;
    const newId = `split-${Date.now()}`;
    const newSplit = {
      id: newId,
      name: trimmed,
      exercises: newSplitKind === 'cardio' ? [makeCardioExercise(newCardioActivity)] : [],
      createdAt: new Date().toISOString(),
    };
    setNewSplitName('');
    setNewSplitKind('strength');
    setShowNewSplitSheet(false);
    setAppData((prev) => ({
      ...prev,
      splits: [...prev.splits, newSplit],
    }));
    setActiveSplitId(newId);
    showToast(`Created ${trimmed}`);
  };

  const handleRenameSplit = () => {
    const trimmed = renameSplitInput.trim();
    if (!trimmed || !activeSplitId) return;
    setShowRenameSplitSheet(false);
    setAppData((prev) => ({
      ...prev,
      splits: prev.splits.map((sp) =>
        sp.id === activeSplitId ? { ...sp, name: trimmed } : sp
      ),
    }));
    showToast('Workout renamed');
  };

  const handleDeleteSplit = (splitId) => {
    if (activeSplitId === splitId) {
      setActiveSplitId(null);
      setWorkoutStartedAt(null);
    }
    setAppData((prev) => ({
      ...prev,
      splits: prev.splits.filter((sp) => sp.id !== splitId),
    }));
    showToast('Workout deleted');
  };

  const handleFinishWorkout = () => {
    const activeSplit = appData.splits.find((s) => s.id === activeSplitId);
    if (!activeSplit || !workoutStartedAt) return;

    const finishedAt = new Date().toISOString();

    const loggedExercises = draftExercises
      .map((ex) => {
        if (ex.type === 'cardio') {
          if (!ex.cardio?.completed || !validCardio(ex.cardio, ex.activityId)) return null;
          const estimate = estimateCardio(ex.activityId, ex.cardio, latestWeight || appData.profile?.startingWeight);
          return { id: ex.id, type: 'cardio', activityId: ex.activityId, name: ex.name, muscle: null, sets: [],
            cardio: { ...ex.cardio, ...estimate, completed: true } };
        }
        const chosenSets = ex.sets.filter((s) => s.completed);
        return {
          id: ex.id,
          name: ex.name,
          muscle: ex.muscle,
          sets: chosenSets.map((s) => ({
            weight: Number(s.weight) || 0,
            reps: Number(s.reps) || 0,
            completedAt: s.completedAt || finishedAt,
          })),
        };
      })
      .filter((ex) => ex && (ex.type === 'cardio' || ex.sets.length > 0));

    if (loggedExercises.length === 0) {
      showToast('Complete at least one set or cardio activity first');
      return;
    }

    const newSession = {
      id: `sess-${Date.now()}`,
      splitId: activeSplit.id,
      splitName: activeSplit.name,
      date: finishedAt,
      startedAt: workoutStartedAt,
      endedAt: finishedAt,
      exercises: loggedExercises,
    };
    newSession.recap = buildWorkoutRecap(newSession, findPreviousWorkout(newSession, appData.sessions));

    const nextTemplateExercises = draftExercises.map((ex) => ({
      id: ex.id,
      name: ex.name,
      ...(ex.type === 'cardio' ? { type: 'cardio', activityId: ex.activityId, cardio: emptyCardio() } : {}),
      muscle: ex.muscle,
      sets: ex.type === 'cardio' ? [] : [{ weight: '', reps: '' }],
    }));

    setAppData((prev) => ({
      ...prev,
      activeWorkout: null,
      sessions: [...prev.sessions, newSession],
      splits: prev.splits.map((sp) =>
        sp.id === activeSplit.id ? { ...sp, exercises: nextTemplateExercises } : sp
      ),
    }));
    setWorkoutStartedAt(null);
    setActiveSplitId(null);
    setRecapSessionId(newSession.id);
    setRecapFromHistory(false);
    setActiveTab('recap');
  };

  const handleSaveProfile = (nextProfile, { isOnboarding = false } = {}) => {
    const nowIso = new Date().toISOString();
    const roundedWeight = Math.round(Number(nextProfile.weight) * 10) / 10;

    setAppData((prev) => {
      const hasHistory =
        prev.sessions.length > 0 || prev.splits.length > 0 || prev.weightLogs.length > 0;
      const nextWeightLogs = [...prev.weightLogs];
      const sortedLogs = [...nextWeightLogs].sort(
        (a, b) => new Date(a.date) - new Date(b.date)
      );
      const latestLog = sortedLogs.length > 0 ? sortedLogs[sortedLogs.length - 1] : null;

      if (nextWeightLogs.length === 0) {
        nextWeightLogs.push({
          id: `w-${Date.now()}`,
          date: nowIso,
          weight: roundedWeight,
        });
      } else if (!isOnboarding && (!latestLog || Number(latestLog.weight) !== roundedWeight)) {
        nextWeightLogs.push({
          id: `w-${Date.now()}`,
          date: nowIso,
          weight: roundedWeight,
        });
      }

      const cleanedProfile = {
        name: nextProfile.name.trim(),
        age: Math.round(Number(nextProfile.age)),
        height: Math.round(Number(nextProfile.height) * 10) / 10,
        startingWeight: isOnboarding
          ? roundedWeight
          : prev.profile?.startingWeight ?? roundedWeight,
        goal: nextProfile.goal,
      };

      return {
        ...prev,
        startedAt: isOnboarding && !hasHistory ? nowIso : prev.startedAt,
        profile: cleanedProfile,
        weightLogs: nextWeightLogs,
      };
    });

    if (isOnboarding) {
      showToast(`Welcome, ${nextProfile.name.trim()}`);
    } else {
      setShowProfileSheet(false);
      showToast('Profile updated');
    }
  };

  const handleSaveWeight = () => {
    const val = parseFloat(weightInput);
    if (Number.isNaN(val) || val <= 0) return;
    setShowWeightSheet(false);
    setAppData((prev) => ({
      ...prev,
      weightLogs: [
        ...prev.weightLogs,
        { id: `w-${Date.now()}`, date: new Date().toISOString(), weight: val },
      ],
    }));
    showToast(`${val.toFixed(1)} kg logged`);
  };

  const handleDeleteSession = (sessId) => {
    setAppData((prev) => ({
      ...prev,
      sessions: prev.sessions.filter((s) => s.id !== sessId),
    }));
    showToast('Session removed');
  };

  const applyCustomModelFile = useCallback(
    async (file) => {
      if (!file) return;
      const lowerName = (file.name || '').toLowerCase();
      if (!lowerName.endsWith('.glb') && !lowerName.endsWith('.gltf')) {
        showToast('Select a .glb or .gltf file');
        return;
      }
      try {
        const buffer = await file.arrayBuffer();
        const blob = new Blob([buffer], { type: 'model/gltf-binary' });
        const nextUrl = URL.createObjectURL(blob);
        setCustomModelUrl((prevUrl) => {
          if (prevUrl) {
            try {
              URL.revokeObjectURL(prevUrl);
            } catch (err) {
              console.error('Failed to release previous model URL:', err);
            }
          }
          return nextUrl;
        });
        setCustomModelName(file.name);
        setAppData((prev) => ({ ...prev, customModelEnabled: true }));
        setShowResetSheet(false);
        const persisted = await saveCustomModelToDB(file.name, buffer);
        showToast(persisted ? `Saved ${file.name}` : `Loaded ${file.name}`);
      } catch (err) {
        console.error('Failed to load model file:', err);
        showToast('Could not load 3D model');
      }
    },
    [showToast]
  );

  const handleModelFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      await applyCustomModelFile(file);
    }
  };

  const handleResetModel = async () => {
    try {
      if (customModelUrl) {
        URL.revokeObjectURL(customModelUrl);
      }
    } catch (err) {
      console.error('Failed to release previous model URL:', err);
    }
    await deleteCustomModelFromDB();
    setCustomModelUrl(null);
    setCustomModelName('');
    setAppData((prev) => ({ ...prev, customModelEnabled: false }));
    showToast('Reset to default figure');
  };

  const handleClearAllData = async () => {
    setShowResetSheet(false);
    await deleteCustomModelFromDB();
    if (customModelUrl) {
      try {
        URL.revokeObjectURL(customModelUrl);
      } catch (err) {
        console.error('Failed to release model URL:', err);
      }
    }
    const fresh = createInitialLocalData();
    setAppData(fresh);
    setCustomModelUrl(null);
    setCustomModelName('');
    setActiveSplitId(null);
    setDraftExercises([]);
    setSelectedExerciseName('');
    setSelectedMuscle(null);
    setWorkoutStartedAt(null);
    showToast('All data cleared');
  };

  const completedSetsCount = useMemo(
    () =>
      draftExercises.reduce(
        (total, ex) => total + ex.sets.filter((s) => s.completed).length,
        0
      ),
    [draftExercises]
  );

  const activeSplit = useMemo(
    () => appData.splits.find((s) => s.id === activeSplitId) || null,
    [appData.splits, activeSplitId]
  );

  // ============================================================================
  // RENDER
  // ============================================================================
  if (!appData.profile) {
    return (
      <div className="sable-app min-h-screen bg-[#0E0F10] text-[#ECEAE4] flex justify-center selection:bg-[#29233D] selection:text-[#D4CAFF]">
        <SableGlobalStyles />
        <div className="w-full max-w-[430px] min-h-screen px-5 py-7 flex flex-col bg-[#0E0F10] sable-grain border-x border-white/[0.04]">
          {websiteApkUrl && <div className="flex justify-end mb-3"><ApkDownloadLink /></div>}
          <ProfileSetupForm
            mode="onboarding"
            initialValues={{ weight: latestWeight ?? '' }}
            onSubmit={(values) => handleSaveProfile(values, { isOnboarding: true })}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className={`sable-app min-h-screen text-[#ECEAE4] flex justify-center selection:bg-[#29233D] selection:text-[#D4CAFF] ${
        activeTab === 'home' ? 'bg-[#0D0B14]' : 'bg-[#0E0F10]'
      }`}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          if (!isDraggingModel) setIsDraggingModel(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingModel(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingModel(false);
        const file = e.dataTransfer?.files?.[0];
        if (file) applyCustomModelFile(file);
      }}
    >
      <SableGlobalStyles />

      {/* Drag-and-Drop Overlay for .glb Model Replacement */}
      {isDraggingModel && (
        <div className="fixed inset-0 z-50 bg-[#0D0B14]/80 border-2 border-dashed border-[#AB98FF]/60 flex items-center justify-center pointer-events-none">
          <div className="px-5 py-3 rounded-2xl bg-[#1B1D1F] border border-white/[0.08] text-[14px] font-medium text-[#ECEAE4] flex items-center gap-2.5">
            <Upload className="w-4 h-4 text-[#AB98FF]" />
            <span>Drop .glb model to replace figure</span>
          </div>
        </div>
      )}

      {/* Full-Screen 3D Mannequin Stage on Home Tab */}
      {activeTab === 'home' && (
        <MuscleMannequin3D
          dailyMuscleSets={dailyMuscleSets}
          selectedMuscle={selectedMuscle}
          onSelectMuscle={setSelectedMuscle}
          customModelUrl={appData.customModelEnabled ? customModelUrl : null}
          defaultModelUrl={bundledModelUrl}
        />
      )}

      {/* Mobile-First Centered Frame (transparent & borderless on Home so full-screen bg breathes) */}
      <div
        className={`sable-frame w-full max-w-[430px] min-h-screen relative flex flex-col ${
          activeTab === 'home'
            ? 'bg-transparent pointer-events-none'
            : 'bg-[#0E0F10] sable-grain border-x border-white/[0.04]'
        }`}
      >
        {/* Quiet Toast Notification */}
        {toastMsg && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#222528] border border-white/[0.08] text-[13px] text-[#ECEAE4] font-medium pointer-events-auto">
            {toastMsg}
          </div>
        )}

        {/* ================================================================ */}
        {/* TOP HEADER BAR                                                   */}
        {/* ================================================================ */}
        <header className="sable-header relative z-20 px-5 pt-5 pb-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {activeTab === 'home' && <NyxMark size={34} />}
            <span className="font-hubot text-[20px] font-semibold tracking-tight text-[#ECEAE4]">
              {activeTab === 'home'
                ? 'NYX'
                : activeTab === 'workout'
                ? 'Workout'
                : activeTab === 'recap' ? 'Workout summary' : 'Stats'}
            </span>
            {activeTab === 'home' && <span className="text-[11px] text-[#AB98FF]">Week {weekInfo.weekNumber}</span>}
          </div>

          {activeTab !== 'recap' && <div className="flex items-center gap-2 pointer-events-auto">
            {/* Compact Body Weight Pill */}
            <button
              type="button"
              onClick={() => {
                setWeightInput('');
                setShowWeightSheet(true);
              }}
              className="flex items-center gap-2 pl-3 pr-2 py-1.5 rounded-full bg-[#151718] border border-white/[0.06] hover:bg-[#1B1D1F] transition-colors duration-150"
            >
              <span className="font-mono tabular-nums text-[13px] text-[#ECEAE4]">
                {latestWeight ? `${latestWeight.toFixed(1)} kg` : 'Log kg'}
              </span>
              <span className="w-5 h-5 rounded-full bg-[#222528] flex items-center justify-center text-[#8A8D8F]">
                <Plus className="w-3 h-3" />
              </span>
            </button>

            {/* Subtle Settings / Data / 3D Model Button */}
            <button
              type="button"
              onClick={() => setShowResetSheet(true)}
              className="w-8 h-8 rounded-full bg-[#151718] border border-white/[0.06] flex items-center justify-center text-[#8A8D8F] hover:text-[#ECEAE4] transition-colors duration-150"
              aria-label="Settings"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>}
        </header>

        {activeTab === 'home' && <div className="nyx-cardio-anchor">
          <button type="button" onClick={() => setShowCardioInfo(true)}
            className="nyx-cardio-meter pointer-events-auto" aria-label={`Cardio ${cardioProgress.period}: ${cardioProgress.value} of ${cardioProgress.goal} ${cardioProgress.unit}`}>
            <HeartMeter progress={cardioProgress.progress} />
            <span><span className="block text-[12px] font-semibold text-[#ECEAE4]">Cardio</span>
              <span className="block text-[10px] text-[#B8B1C7] whitespace-nowrap">{cardioProgress.personalized ? '~' : ''}{cardioProgress.value} / {cardioProgress.goal} {cardioProgress.unit}</span></span>
          </button>
        </div>}
        {activeTab === 'home' && <div className="relative z-20 px-5 pb-2 flex justify-end">
          <ApkDownloadLink />
        </div>}

        {activeTab === 'home' && Object.values(dailyMuscleSets).some(Boolean) && <div className="nyx-heatmap-key">
          <span>{figureMuscles.day === localDayKey ? 'Today' : formatShortDate(figureMuscles.day + 'T12:00:00')}</span>
          <span className="flex items-center gap-2" aria-label="Green one set, orange two sets, red three or more sets">
            {[[1, DAILY_MUSCLE_COLORS.green], [2, DAILY_MUSCLE_COLORS.orange], ['3+', DAILY_MUSCLE_COLORS.red]].map(([n, color]) =>
              <span key={n} className="flex items-center gap-1"><i style={{ backgroundColor: color }} />{n}</span>)}
          </span>
        </div>}

        {showCardioInfo && <div className="fixed inset-0 z-50 pointer-events-auto flex items-end justify-center bg-black/60" onClick={() => setShowCardioInfo(false)}>
          <section role="dialog" aria-modal="true" aria-label="Cardio goal" onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px] p-5 rounded-t-3xl bg-[#1B1D1F] border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between"><h2 className="text-[17px] font-semibold">Cardio goal</h2>
              <button type="button" aria-label="Close cardio goal" onClick={() => setShowCardioInfo(false)} className="p-2"><X size={18} /></button></div>
            <div className="flex items-center gap-3"><HeartMeter progress={cardioProgress.progress} />
              <span className="text-[15px]">{cardioProgress.value} / {cardioProgress.goal} {cardioProgress.unit} · {cardioProgress.period}</span></div>
            <p className="text-[13px] text-[#B8B1C7]">{cardioProgress.personalized
              ? 'This estimated weekly energy goal uses your age, height and weight with a moderate activity reference. It is not a safe exercise limit.'
              : cardioProgress.period === 'Today' ? 'This daily activity goal uses minutes. It is not an exercise limit.'
              : 'This activity goal uses minutes. Vigorous minutes count twice toward the weekly goal. It is not an exercise limit.'}</p>
            <button type="button" onClick={() => setShowCardioInfo(false)} className="w-full py-3 rounded-2xl bg-[#C4B6FF] text-[#0E0F10] font-semibold">Done</button>
          </section>
        </div>}

        {/* ================================================================ */}
        {/* MAIN CONTENT AREA (Workout & Stats Views)                        */}
        {/* ================================================================ */}
        {activeTab !== 'home' && (
          <main className="flex-1 px-5 pb-28">
            {/* -------------------------------------------------------------- */}
            {/* VIEW 2: WORKOUT — CUSTOM WORKOUTS & FAST LOGGER                */}
            {/* -------------------------------------------------------------- */}
            {activeTab === 'workout' && (
              <div className="space-y-4">
                {!activeSplit ? (
                  /* Saved Workouts List & Add Workout Entry */
                  <div className="space-y-3">
                    {appData.splits.length === 0 ? (
                      <div className="p-8 rounded-2xl bg-[#151718] border border-white/[0.06] text-center space-y-4">
                        <div className="w-11 h-11 mx-auto rounded-2xl bg-[#1B1D1F] border border-white/[0.06] flex items-center justify-center text-[#8A8D8F]">
                          <Dumbbell className="w-5 h-5" />
                        </div>
                        <div className="space-y-1">
                          <div className="text-[15px] font-semibold text-[#ECEAE4]">
                            No workouts yet
                          </div>
                          <div className="text-[13px] text-[#8A8D8F]">
                            Create a workout and add your exercises once
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => { setNewSplitKind('strength'); setShowNewSplitSheet(true); }}
                          className="w-full py-3.5 rounded-2xl bg-[#C4B6FF] text-[#0E0F10] text-[14px] font-semibold hover:bg-[#D9D0FF] transition-colors flex items-center justify-center gap-2"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Add Workout</span>
                        </button>
                        <button type="button" onClick={() => { setNewSplitKind('cardio'); setShowNewSplitSheet(true); }}
                          className="w-full py-3 rounded-2xl bg-[#29233D] text-[#D4CAFF] text-[14px] font-semibold">Add Cardio Workout</button>
                      </div>
                    ) : (
                      <>
                        <div className="space-y-2.5">
                          {appData.splits.map((split) => {
                            const uniqueMuscles = Array.from(
                              new Set(split.exercises.map((e) => e.muscle).filter(Boolean))
                            ).slice(0, 3);
                            return (
                              <div
                                key={split.id}
                                className="flex items-center gap-2 p-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] hover:bg-[#222528] transition-colors duration-150"
                              >
                                <button
                                  type="button"
                                  onClick={() => setActiveSplitId(split.id)}
                                  className="flex-1 text-left min-w-0 flex items-center justify-between gap-3"
                                >
                                  <div className="min-w-0">
                                    <div className="text-[15px] font-semibold text-[#ECEAE4] truncate">
                                      {split.name}
                                    </div>
                                    <div className="text-[12px] text-[#8A8D8F] mt-0.5 truncate">
                                      <span className="font-mono tabular-nums">
                                        {split.exercises.length}{' '}
                                        {split.exercises.length === 1 ? 'exercise' : 'exercises'}
                                      </span>
                                      {uniqueMuscles.length > 0 && (
                                        <span> · {uniqueMuscles.join(', ')}</span>
                                      )}
                                    </div>
                                  </div>
                                  <ChevronRight className="w-4 h-4 text-[#8A8D8F] shrink-0" />
                                </button>
                              </div>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          onClick={() => { setNewSplitKind('strength'); setShowNewSplitSheet(true); }}
                          className="w-full py-3.5 rounded-2xl bg-[#C4B6FF] text-[#0E0F10] text-[14px] font-semibold hover:bg-[#D9D0FF] transition-colors flex items-center justify-center gap-2"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Add Workout</span>
                        </button>
                        <button type="button" onClick={() => { setNewSplitKind('cardio'); setShowNewSplitSheet(true); }}
                          className="w-full py-3 rounded-2xl bg-[#29233D] text-[#D4CAFF] text-[14px] font-semibold">Add Cardio Workout</button>
                      </>
                    )}
                  </div>
                ) : (
                  /* Active Workout Logger View */
                  <>
                    {/* Workout Top Bar (Back, Clickable Name to Rename, Delete) */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (workoutStartedAt) setActiveTab('home');
                            else setActiveSplitId(null);
                          }}
                          className="w-9 h-9 rounded-full bg-[#151718] border border-white/[0.06] flex items-center justify-center text-[#8A8D8F] hover:text-[#ECEAE4] shrink-0 transition-colors"
                          aria-label="Back to workouts"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setRenameSplitInput(activeSplit.name);
                            setShowRenameSplitSheet(true);
                          }}
                          className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#151718] border border-white/[0.06] hover:bg-[#1B1D1F] min-w-0 transition-colors"
                          aria-label="Rename workout"
                        >
                          <span className="font-hubot text-[15px] font-semibold text-[#ECEAE4] truncate">
                            {activeSplit.name}
                          </span>
                          <Pencil className="w-3 h-3 text-[#8A8D8F] shrink-0" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (!workoutStartedAt) { handleDeleteSplit(activeSplit.id); return; }
                          if (!window.confirm('Discard this active workout?')) return;
                          setWorkoutStartedAt(null);
                          setActiveSplitId(null);
                          setAppData((prev) => ({ ...prev, activeWorkout: null }));
                        }}
                        className="w-9 h-9 rounded-full bg-[#151718] border border-white/[0.06] flex items-center justify-center text-[#8A8D8F] hover:text-[#C4746E] shrink-0 transition-colors"
                        aria-label={workoutStartedAt ? 'Discard active workout' : 'Delete workout'}
                      >
                        {workoutStartedAt ? <X className="w-4 h-4" /> : <Trash2 className="w-3.5 h-3.5" />}
                      </button>
                    </div>

                    {/* Exercise Cards */}
                    <div className="space-y-3">
                      {draftExercises.length === 0 ? (
                        <div className="p-8 rounded-2xl bg-[#151718] border border-white/[0.06] text-center">
                          <p className="text-[13px] text-[#8A8D8F] mb-3">
                            No exercises in this workout
                          </p>
                          <button
                            type="button"
                            onClick={() => setShowAddExerciseSheet(true)}
                            className="px-4 py-2 rounded-full bg-[#1B1D1F] border border-white/[0.08] text-[13px] font-medium text-[#ECEAE4]"
                          >
                            + Add Exercise
                          </button>
                          <button type="button" onClick={() => setShowAddCardioSheet(true)}
                            className="ml-2 px-4 py-2 rounded-full bg-[#29233D] text-[#D4CAFF] text-[13px] font-medium">+ Add Cardio</button>
                        </div>
                      ) : (
                        draftExercises.map((ex, exIdx) => ex.type === 'cardio' ? (
                          <CardioCard key={ex.id} exercise={ex} weight={latestWeight || appData.profile?.startingWeight}
                            started={Boolean(workoutStartedAt)} onUpdate={updateCardio}
                            onToggle={() => toggleCardioComplete(ex)} onRemove={() => removeExerciseFromSplit(ex.id)} />
                        ) : (
                          <div
                            key={ex.id}
                            className="p-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.06]"
                          >
                            <div className="flex items-center justify-between mb-3">
                              <div className="flex items-center gap-2 min-w-0">
                                <h3 className="text-[15px] font-semibold text-[#ECEAE4] truncate">
                                  {ex.name}
                                </h3>
                                <div className="relative shrink-0">
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#151718] border border-white/[0.05] text-[11px] text-[#8A8D8F]">
                                    {ex.muscle}
                                  </span>
                                  <select
                                    value={ex.muscle}
                                    onChange={(e) =>
                                      updateExerciseMuscle(ex.id, e.target.value)
                                    }
                                    aria-label={`Change muscle group for ${ex.name}`}
                                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer bg-[#151718] text-[#ECEAE4]"
                                  >
                                    {MUSCLE_GROUPS.map((m) => (
                                      <option key={m} value={m} className="bg-[#151718]">
                                        {m}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeExerciseFromSplit(ex.id)}
                                className="w-7 h-7 rounded-lg flex items-center justify-center text-[#8A8D8F] hover:text-[#C4746E] shrink-0 transition-colors"
                                aria-label={`Remove ${ex.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {/* Set Columns Header */}
                            <div className="grid grid-cols-[32px_1fr_1fr_36px_28px] gap-2 px-1 pb-1.5 text-[11px] font-medium text-[#8A8D8F]">
                              <span className="text-center">Set</span>
                              <span className="text-center">kg</span>
                              <span className="text-center">Reps</span>
                              <span />
                              <span />
                            </div>

                            {/* Set Rows */}
                            <div className="space-y-1.5">
                              {ex.sets.map((st, setIdx) => (
                                <div
                                  key={st.id}
                                  className={`grid grid-cols-[32px_1fr_1fr_36px_28px] gap-2 items-center p-1.5 rounded-xl transition-colors duration-150 ${
                                    st.completed
                                      ? 'bg-[#29233D]/60 border border-[#AB98FF]/25'
                                      : 'bg-[#151718] border border-white/[0.04]'
                                  }`}
                                >
                                  <span className="text-center font-mono tabular-nums text-[12px] text-[#8A8D8F]">
                                    {setIdx + 1}
                                  </span>

                                  <input
                                    type="number"
                                    disabled={st.completed}
                                    inputMode="decimal"
                                    step="0.5"
                                    value={st.weight}
                                    onChange={(e) =>
                                      updateDraftSet(exIdx, setIdx, 'weight', e.target.value)
                                    }
                                    aria-label={`Set ${setIdx + 1} weight`}
                                    className="w-full py-1.5 px-2 rounded-lg bg-[#1B1D1F] border border-white/[0.05] text-center font-mono tabular-nums text-[14px] text-[#ECEAE4] focus:outline-none focus:border-white/[0.16]"
                                  />

                                  <input
                                    type="number"
                                    disabled={st.completed}
                                    inputMode="numeric"
                                    value={st.reps}
                                    onChange={(e) =>
                                      updateDraftSet(exIdx, setIdx, 'reps', e.target.value)
                                    }
                                    aria-label={`Set ${setIdx + 1} reps`}
                                    className="w-full py-1.5 px-2 rounded-lg bg-[#1B1D1F] border border-white/[0.05] text-center font-mono tabular-nums text-[14px] text-[#ECEAE4] focus:outline-none focus:border-white/[0.16]"
                                  />

                                  <button
                                    type="button"
                                    disabled={!workoutStartedAt}
                                    onClick={() => toggleSetComplete(exIdx, setIdx)}
                                    aria-label={
                                      st.completed
                                        ? `Mark set ${setIdx + 1} incomplete`
                                        : `Complete set ${setIdx + 1}`
                                    }
                                    className={`w-8 h-8 mx-auto rounded-full flex items-center justify-center border transition-colors duration-150 ${
                                      st.completed
                                        ? 'bg-[#AB98FF] border-[#AB98FF] text-[#0E0F10]'
                                        : 'bg-[#1B1D1F] border-white/[0.1] text-[#8A8D8F] hover:text-[#ECEAE4]'
                                    }`}
                                  >
                                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                  </button>

                                  <button
                                    type="button"
                                    disabled={ex.sets.length <= 1}
                                    onClick={() => removeSetFromExercise(exIdx, setIdx)}
                                    aria-label={`Remove set ${setIdx + 1}`}
                                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[#8A8D8F] hover:text-[#C4746E] disabled:opacity-25 disabled:pointer-events-none transition-colors"
                                  >
                                    <Minus className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>

                            {workoutStartedAt && (
                              <div className="grid grid-cols-2 gap-2 mt-2.5">
                                <button type="button" onClick={() => addSetToExercise(exIdx)}
                                  className="py-2 rounded-xl bg-[#151718] border border-white/[0.05] text-[12px] text-[#B8BDB8] flex items-center justify-center gap-1.5">
                                  <Plus className="w-3.5 h-3.5" /> Add set
                                </button>
                                <button type="button" onClick={() => addSetToExercise(exIdx, true)}
                                  className="py-2 rounded-xl bg-[#151718] border border-white/[0.05] text-[12px] text-[#B8BDB8] flex items-center justify-center">
                                  Duplicate set
                                </button>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>

                    {/* Workout Bottom Actions */}
                    {(draftExercises.length > 0 || workoutStartedAt) && (
                      <div className="space-y-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowAddExerciseSheet(true)}
                          className="w-full py-3 rounded-2xl bg-[#151718] border border-white/[0.06] text-[13px] font-medium text-[#ECEAE4] hover:bg-[#1B1D1F] flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Plus className="w-4 h-4 text-[#8A8D8F]" />
                          <span>Add Exercise</span>
                        </button>
                        <button type="button" onClick={() => setShowAddCardioSheet(true)}
                          className="w-full py-3 rounded-2xl bg-[#29233D] border border-[#AB98FF]/20 text-[#D4CAFF] text-[13px] font-medium">+ Add Cardio</button>

                        <button
                          type="button"
                          onClick={() => {
                            if (workoutStartedAt) handleFinishWorkout();
                            else setWorkoutStartedAt(new Date().toISOString());
                          }}
                          className="w-full py-3.5 rounded-2xl bg-[#C4B6FF] text-[#0E0F10] text-[14px] font-semibold hover:bg-[#D9D0FF] transition-colors flex items-center justify-center gap-2"
                        >
                          <span>{workoutStartedAt ? 'End workout' : 'Start workout'}</span>
                          {completedSetsCount > 0 && (
                            <span className="font-mono tabular-nums text-[12px] px-2 py-0.5 rounded-full bg-[#0E0F10]/10">
                              {completedSetsCount}
                            </span>
                          )}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {activeTab === 'recap' && (() => {
              const session = appData.sessions.find((s) => s.id === recapSessionId);
              return session ? <WorkoutRecap session={session} previous={findPreviousWorkout(session, appData.sessions)}
                figureUrl={bundledModelUrl} customModelUrl={appData.customModelEnabled ? customModelUrl : null}
                onDelete={recapFromHistory ? () => {
                  if (!window.confirm('Delete this saved workout record?')) return;
                  handleDeleteSession(session.id);
                  setRecapSessionId(null);
                  setActiveTab('stats');
                } : undefined}
                onDone={() => { setRecapSessionId(null); setActiveTab('home'); }} /> : null;
            })()}

            {/* -------------------------------------------------------------- */}
            {/* VIEW 3: STATS — MUSCLE BALANCE & TRAJECTORY CHARTS             */}
            {/* -------------------------------------------------------------- */}
            {activeTab === 'stats' && (
              <div className="space-y-4">
                <section className="p-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] space-y-3">
                  <h2 className="text-[16px] font-semibold">This week</h2>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      ['Workouts', weeklyStats.workouts], ['Sets', weeklyStats.sets], ['Total lifted', formatLifted(weeklyStats.volume)]
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-xl bg-[#151718] p-2.5">
                        <div className="text-[11px] text-[#8A8D8F]">{label}</div>
                        <div className="text-[14px] font-mono mt-1">{value}</div>
                      </div>
                    ))}
                  </div>
                </section>
                {weeklyStats.cardio.count > 0 && <section className="p-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] space-y-3">
                  <h2 className="text-[16px] font-semibold">Weekly cardio</h2>
                  <div className="grid grid-cols-2 gap-2">
                    {[[ 'Time', `${Math.round(weeklyStats.cardio.minutes)} min` ], [ 'Estimated energy', `~${weeklyStats.cardio.calories} kcal` ]].map(([label, value]) =>
                      <div key={label} className="rounded-xl bg-[#151718] p-2.5"><div className="text-[11px] text-[#8A8D8F]">{label}</div><div className="text-[14px] font-mono mt-1">{value}</div></div>)}
                  </div>
                </section>}
                <section className="p-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] space-y-3">
                  <h2 className="text-[16px] font-semibold">Weekly sets</h2>
                  {MUSCLE_GROUPS.map((muscle) => {
                    const count = weeklyStats.muscles[muscle];
                    const max = Math.max(1, ...Object.values(weeklyStats.muscles));
                    return (
                      <div key={muscle} className="space-y-1">
                        <div className="flex justify-between text-[12px]">
                          <span>{muscle}</span><span className="font-mono text-[#8A8D8F]">{count}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#151718] overflow-hidden">
                          <div className="h-full rounded-full bg-[#AB98FF]" style={{ width: (count / max * 100) + '%' }} />
                        </div>
                      </div>
                    );
                  })}
                </section>

                {/* Exercise Progression Line Chart */}
                <section className="p-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] space-y-4">
                  <h2 className="text-[16px] font-semibold">Training progress</h2>
                  <div className="flex flex-col gap-2">
                    <div className="relative min-w-0 flex-1">
                      <select
                        value={selectedExerciseName}
                        onChange={(e) => { setSelectedExerciseName(e.target.value); if (!e.target.value) setChartMetric('volume'); }}
                        aria-label="Select exercise progression chart"
                        className="w-full appearance-none bg-[#151718] border border-white/[0.06] rounded-xl pl-3 pr-8 py-2 text-[13px] font-medium text-[#ECEAE4] focus:outline-none disabled:text-[#8A8D8F]"
                      >
                        <option value="">All workouts</option>
                        {allExerciseNames.map((name) => (
                            <option key={name} value={name} className="bg-[#151718]">
                              {name}
                            </option>
                          ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-[#8A8D8F] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                    </div>

                    <div className="flex items-center self-start p-0.5 rounded-full bg-[#151718] border border-white/[0.06] shrink-0">
                      {[
                        { id: 'volume', label: 'Volume' },
                        { id: 'weight', label: 'Weight' },
                        { id: 'reps', label: 'Reps' },
                      ].filter((tab) => selectedExerciseName || tab.id === 'volume').map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setChartMetric(tab.id)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors duration-150 ${
                            chartMetric === tab.id
                              ? 'bg-[#342b4b] text-[#E4DFFF]'
                              : 'text-[#8A8D8F] hover:text-[#ECEAE4]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {chartMetric === 'volume' && <div className="text-[11px] text-[#8A8D8F]">Weight × reps per session</div>}
                  {chartMetric === 'volume' && exerciseChartData.length > 0 && <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[17px] text-[#ECEAE4]">{formatLifted(exerciseChartData.at(-1).volume)}</span>
                    {exerciseChartData.length > 1 && (() => {
                      const change = roundWorkoutValue(exerciseChartData.at(-1).volume - exerciseChartData.at(-2).volume);
                      return <span className="text-[11px]" style={{ color: change > 0 ? '#79D79F' : '#8A8D8F' }}>
                        {change > 0 ? '+' : change < 0 ? '−' : ''}{formatLifted(Math.abs(change))} vs previous</span>;
                    })()}
                  </div>}

                  {exerciseChartData.length === 0 ? (
                    <div className="h-44 rounded-xl bg-[#151718] border border-white/[0.04] flex items-center justify-center text-[13px] text-[#8A8D8F]">
                      Log a workout to view progression
                    </div>
                  ) : (
                    <div className="h-44 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={exerciseChartData}
                          margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="exerciseAreaGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={COLORS.sage} stopOpacity={0.22} />
                              <stop offset="100%" stopColor={COLORS.sage} stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <XAxis
                            dataKey="date"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: COLORS.muted, fontSize: 11 }}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: COLORS.muted, fontSize: 11 }}
                            domain={['auto', 'auto']}
                          />
                          <Tooltip
                            content={
                              <MatteChartTooltip
                                unit={chartMetric === 'reps' ? 'reps' : 'kg'}
                              />
                            }
                          />
                          <Area
                            type="monotone"
                            dataKey={chartMetric}
                            stroke={COLORS.sage}
                            strokeWidth={2}
                            fill="url(#exerciseAreaGrad)"
                            dot={{ r: 3, fill: COLORS.sage, strokeWidth: 0 }}
                            activeDot={{ r: 4, fill: COLORS.sageText, strokeWidth: 0 }}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </section>

                {/* Body Weight Trajectory Chart */}
                <section className="p-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[12px] font-medium text-[#8A8D8F]">
                        Body Weight
                      </div>
                      <div className="font-hubot text-[20px] font-semibold tabular-nums text-[#ECEAE4] mt-0.5">
                        {latestWeight ? `${latestWeight.toFixed(1)} kg` : '—'}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setWeightInput('');
                        setShowWeightSheet(true);
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#151718] border border-white/[0.06] text-[12px] font-medium text-[#ECEAE4] hover:bg-[#222528] transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#8A8D8F]" />
                      <span>Log</span>
                    </button>
                  </div>

                  {weightChartData.length === 0 ? (
                    <div className="h-40 rounded-xl bg-[#151718] border border-white/[0.04] flex items-center justify-center text-[13px] text-[#8A8D8F]">
                      Log your body weight to track trend
                    </div>
                  ) : (
                    <div className="h-40 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={weightChartData}
                          margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="weightAreaGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={COLORS.clay} stopOpacity={0.22} />
                              <stop offset="100%" stopColor={COLORS.clay} stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <XAxis
                            dataKey="date"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: COLORS.muted, fontSize: 11 }}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: COLORS.muted, fontSize: 11 }}
                            domain={['dataMin - 1', 'dataMax + 1']}
                          />
                          <Tooltip content={<MatteChartTooltip unit="kg" />} />
                          <Area
                            type="monotone"
                            dataKey="weight"
                            stroke={COLORS.clay}
                            strokeWidth={2}
                            fill="url(#weightAreaGrad)"
                            dot={{ r: 3, fill: COLORS.clay, strokeWidth: 0 }}
                            activeDot={{ r: 4, fill: COLORS.clayText, strokeWidth: 0 }}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </section>

                <WorkoutCalendar sessions={appData.sessions} onOpen={(id) => {
                  setRecapSessionId(id);
                  setRecapFromHistory(true);
                  setActiveTab('recap');
                }} />
              </div>
            )}
          </main>
        )}

        {/* ================================================================ */}
        {/* FLOATING 3-ICON MATTE BOTTOM NAVIGATION BAR                      */}
        {/* ================================================================ */}
        {activeTab !== 'recap' && <nav className="sable-nav fixed bottom-5 left-1/2 -translate-x-1/2 z-40 pointer-events-auto flex items-center gap-1 p-1.5 rounded-full bg-[#1B1D1F] border border-white/[0.08]">
          {[
            { id: 'home', label: 'Home', Icon: Home },
            { id: 'workout', label: 'Workout', Icon: Dumbbell },
            { id: 'stats', label: 'Stats', Icon: BarChart3 },
          ].map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-full text-[13px] font-medium transition-colors duration-150 ${
                  active
                    ? 'bg-[#C4B6FF] text-[#0E0F10]'
                    : 'text-[#8A8D8F] hover:text-[#ECEAE4]'
                }`}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className="w-4 h-4" />
                {active && <span>{label}</span>}
              </button>
            );
          })}
        </nav>}

        {/* ================================================================ */}
        {/* BOTTOM SHEET: LOG BODY WEIGHT                                    */}
        {/* ================================================================ */}
        {showWeightSheet && (
          <div
            className="fixed inset-0 z-50 pointer-events-auto flex items-end justify-center bg-black/60"
            onClick={() => setShowWeightSheet(false)}
          >
            <div
              className="w-full max-w-[430px] max-h-[90vh] overflow-y-auto p-5 pb-7 rounded-t-3xl bg-[#151718] border-t border-white/[0.08]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-5">
                <h3 className="font-hubot text-[17px] font-semibold text-[#ECEAE4]">
                  Log Body Weight (kg)
                </h3>
                <button
                  type="button"
                  onClick={() => setShowWeightSheet(false)}
                  className="w-8 h-8 rounded-full bg-[#1B1D1F] flex items-center justify-center text-[#8A8D8F]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-3 mb-5">
                <button
                  type="button"
                  onClick={() =>
                    setWeightInput((prev) =>
                      Math.max(20, (parseFloat(prev) || 0) - 0.1).toFixed(1)
                    )
                  }
                  className="w-12 h-12 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] flex items-center justify-center text-[#ECEAE4]"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <div className="flex-1 relative">
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    aria-label="Body weight in kg"
                    value={weightInput}
                    onChange={(e) => setWeightInput(e.target.value)}
                    className="w-full py-3 px-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.08] font-mono tabular-nums text-[22px] font-medium text-center text-[#ECEAE4] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setWeightInput((prev) =>
                      ((parseFloat(prev) || 0) + 0.1).toFixed(1)
                    )
                  }
                  className="w-12 h-12 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] flex items-center justify-center text-[#ECEAE4]"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleSaveWeight}
                className="w-full py-3.5 rounded-2xl bg-[#C4B6FF] text-[#0E0F10] text-[14px] font-semibold"
              >
                Save Weight
              </button>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* BOTTOM SHEET: ADD WORKOUT                                        */}
        {/* ================================================================ */}
        {showNewSplitSheet && (
          <div
            className="fixed inset-0 z-50 pointer-events-auto flex items-end justify-center bg-black/60"
            onClick={() => setShowNewSplitSheet(false)}
          >
            <div
              className="w-full max-w-[430px] p-5 pb-7 rounded-t-3xl bg-[#151718] border-t border-white/[0.08]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-hubot text-[17px] font-semibold text-[#ECEAE4]">
                  {newSplitKind === 'cardio' ? 'New Cardio Workout' : 'New Workout'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowNewSplitSheet(false)}
                  className="w-8 h-8 rounded-full bg-[#1B1D1F] flex items-center justify-center text-[#8A8D8F]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {newSplitKind === 'cardio' && <label className="block text-[12px] text-[#A6A1B5] mb-4">Activity
                <select value={newCardioActivity} onChange={(e) => setNewCardioActivity(e.target.value)} aria-label="Cardio activity"
                  className="w-full mt-1 px-4 py-3 rounded-2xl bg-[#1B1D1F] border border-white/[0.08] text-[14px] text-[#ECEAE4]">
                  {CARDIO_ACTIVITIES.map((activity) => <option key={activity.id} value={activity.id}>{activity.name}</option>)}
                </select>
              </label>}
              <input
                type="text"
                aria-label="Workout name"
                value={newSplitName}
                onChange={(e) => setNewSplitName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreateSplit();
                }}
                className="w-full px-4 py-3 mb-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.08] text-[14px] text-[#ECEAE4] focus:outline-none"
              />

              <button
                type="button"
                onClick={handleCreateSplit}
                className="w-full py-3.5 rounded-2xl bg-[#C4B6FF] text-[#0E0F10] text-[14px] font-semibold"
              >
                Create Workout
              </button>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* BOTTOM SHEET: RENAME WORKOUT                                     */}
        {/* ================================================================ */}
        {showRenameSplitSheet && (
          <div
            className="fixed inset-0 z-50 pointer-events-auto flex items-end justify-center bg-black/60"
            onClick={() => setShowRenameSplitSheet(false)}
          >
            <div
              className="w-full max-w-[430px] p-5 pb-7 rounded-t-3xl bg-[#151718] border-t border-white/[0.08]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-hubot text-[17px] font-semibold text-[#ECEAE4]">
                  Rename Workout
                </h3>
                <button
                  type="button"
                  onClick={() => setShowRenameSplitSheet(false)}
                  className="w-8 h-8 rounded-full bg-[#1B1D1F] flex items-center justify-center text-[#8A8D8F]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <input
                type="text"
                aria-label="Workout name"
                value={renameSplitInput}
                onChange={(e) => setRenameSplitInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleRenameSplit();
                }}
                className="w-full px-4 py-3 mb-4 rounded-2xl bg-[#1B1D1F] border border-white/[0.08] text-[14px] text-[#ECEAE4] focus:outline-none"
              />

              <button
                type="button"
                onClick={handleRenameSplit}
                className="w-full py-3.5 rounded-2xl bg-[#C4B6FF] text-[#0E0F10] text-[14px] font-semibold"
              >
                Save Name
              </button>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* BOTTOM SHEET: ADD CARDIO                                        */}
        {/* ================================================================ */}
        {showAddCardioSheet && (
          <div className="fixed inset-0 z-50 pointer-events-auto flex items-end justify-center bg-black/60" onClick={() => setShowAddCardioSheet(false)}>
            <div className="w-full max-w-[430px] p-5 pb-7 rounded-t-3xl bg-[#151718] border-t border-white/[0.08] space-y-4" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <h3 className="font-hubot text-[17px] font-semibold">Add Cardio</h3>
                <button type="button" aria-label="Close" onClick={() => setShowAddCardioSheet(false)} className="p-2 text-[#8A8D8F]"><X size={18} /></button>
              </div>
              <label className="block text-[12px] text-[#A6A1B5]">Activity
                <select value={newCardioActivity} onChange={(e) => setNewCardioActivity(e.target.value)} aria-label="Cardio activity"
                  className="w-full mt-1 px-4 py-3 rounded-2xl bg-[#1B1D1F] border border-white/[0.08] text-[14px] text-[#ECEAE4]">
                  {CARDIO_ACTIVITIES.map((activity) => <option key={activity.id} value={activity.id}>{activity.name}</option>)}
                </select>
              </label>
              <button type="button" onClick={handleAddCardio} className="w-full py-3.5 rounded-2xl bg-[#C4B6FF] text-[#0E0F10] text-[14px] font-semibold">Add Cardio</button>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* BOTTOM SHEET: ADD EXERCISE TO WORKOUT                            */}
        {/* ================================================================ */}
        {showAddExerciseSheet && (
          <div
            className="fixed inset-0 z-50 pointer-events-auto flex items-end justify-center bg-black/60"
            onClick={() => {
              setShowAddExerciseSheet(false);
              setManualExMuscle(null);
            }}
          >
            <div
              className="w-full max-w-[430px] p-5 pb-7 rounded-t-3xl bg-[#151718] border-t border-white/[0.08]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-hubot text-[17px] font-semibold text-[#ECEAE4]">
                  Add Exercise
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddExerciseSheet(false);
                    setManualExMuscle(null);
                  }}
                  className="w-8 h-8 rounded-full bg-[#1B1D1F] flex items-center justify-center text-[#8A8D8F]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Exercise Input with Live Inline Muscle Badge */}
              <div className="relative mb-4">
                <input
                  type="text"
                  aria-label="Exercise name"
                  value={newExName}
                  onChange={(e) => {
                    setNewExName(e.target.value);
                    if (manualExMuscle) setManualExMuscle(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddExercise();
                  }}
                  className="w-full pl-4 pr-28 py-3 rounded-2xl bg-[#1B1D1F] border border-white/[0.08] text-[14px] text-[#ECEAE4] focus:outline-none focus:border-white/[0.16]"
                />

                {(newExName.trim().length > 0 || manualExMuscle) && (
                  <div className="absolute right-2.5 top-1/2 -translate-y-1/2">
                    <span aria-live="polite" 
                      className={`inline-flex items-center px-2.5 py-1 rounded-full border text-[11px] font-medium whitespace-nowrap ${
                        manualExMuscle || detectedExMuscle
                          ? MUSCLE_BADGE_STYLES[resolvedExMuscle] ||
                            'bg-[#222528] border-white/[0.08] text-[#ECEAE4]'
                          : 'bg-[#222528] border-white/[0.08] text-[#8A8D8F]'
                      }`}
                    >
                      {resolvedExMuscle === 'Lats' ? 'Back' : resolvedExMuscle || 'Select'}
                    </span>
                    <select
                      value={resolvedExMuscle || ''}
                      onChange={(e) => setManualExMuscle(e.target.value)}
                      aria-label="Choose muscle group"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer bg-[#151718] text-[#ECEAE4]"
                    >
                      <option value="" disabled>Select</option>
                      {MUSCLE_GROUPS.map((m) => (
                        <option key={m} value={m} className="bg-[#151718]">
                          {m === 'Lats' ? 'Back' : m}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleAddExercise}
                disabled={!newExName.trim() || !resolvedExMuscle}
                className="w-full py-3.5 rounded-2xl bg-[#C4B6FF] text-[#0E0F10] text-[14px] font-semibold disabled:opacity-40 disabled:pointer-events-none"
              >
                Add Exercise
              </button>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* BOTTOM SHEET: SETTINGS / PROFILE / DATA / 3D MODEL               */}
        {/* ================================================================ */}
        {showResetSheet && (
          <div
            className="fixed inset-0 z-50 pointer-events-auto flex items-end justify-center bg-black/60"
            onClick={() => setShowResetSheet(false)}
          >
            <div
              className="w-full max-w-[430px] max-h-[90vh] overflow-y-auto p-5 pb-7 rounded-t-3xl bg-[#151718] border-t border-white/[0.08]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-hubot text-[17px] font-semibold text-[#ECEAE4]">
                  Settings
                </h3>
                <button
                  type="button"
                  onClick={() => setShowResetSheet(false)}
                  className="w-8 h-8 rounded-full bg-[#1B1D1F] flex items-center justify-center text-[#8A8D8F]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Profile Summary Card */}
              <div className="p-3.5 mb-2.5 rounded-2xl bg-[#1B1D1F] border border-white/[0.06]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#222528] border border-white/[0.06] flex items-center justify-center shrink-0">
                      <User className="w-4 h-4 text-[#8A8D8F]" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-[#ECEAE4] truncate">
                        {appData.profile.name}
                      </div>
                      <div className="text-[11px] text-[#8A8D8F] font-mono tabular-nums truncate">
                        {getGoalLabel(appData.profile.goal)} · {appData.profile.age}y ·{' '}
                        {appData.profile.height} cm
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setShowResetSheet(false);
                      setShowProfileSheet(true);
                    }}
                    className="px-2.5 py-1 rounded-full bg-[#151718] border border-white/[0.06] text-[11px] font-medium text-[#ECEAE4] hover:bg-[#222528] transition-colors shrink-0"
                  >
                    Edit
                  </button>
                </div>
              </div>

              <div className="p-3.5 mb-2.5 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] space-y-3">
                <div className="flex items-center gap-2.5">
              <NyxMark size={38} />
                  <div className="flex-1">
                    <div className="text-[14px] font-medium">NYX app</div>
                    <div className="text-[11px] text-[#8A8D8F]">{installed ? 'Installed' : 'Add to your home screen'}</div>
                  </div>
                  {!installed && <button type="button" onClick={handleInstall}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#29233D] text-[#D4CAFF] text-[12px]">
                    <Download size={14} /> Install
                  </button>}
                </div>
                {!installed && !installPrompt && <p className="text-[11px] text-[#8A8D8F]">
                  On iPhone, use Share → Add to Home Screen. On Android, use the browser menu → Install app.
                </p>}
              </div>

              <div className="p-3.5 mb-2.5 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] space-y-3">
                <div className="flex items-center gap-2.5">
                  <Bell size={17} className="text-[#AB98FF]" />
                  <div className="flex-1">
                    <div className="text-[14px] font-medium">Workout reminders</div>
                    <div className="text-[11px] text-[#8A8D8F]">While the app is open</div>
                  </div>
                  <button type="button" onClick={handleReminderToggle} aria-pressed={Boolean(appData.reminder?.enabled)}
                    className="px-3 py-1.5 rounded-full bg-[#29233D] text-[#D4CAFF] text-[12px]">
                    {appData.reminder?.enabled ? 'On' : 'Enable'}
                  </button>
                </div>
                <label className="flex items-center justify-between gap-2 text-[12px] text-[#8A8D8F]">
                  Reminder time
                  <input type="time" value={reminderTime} onChange={(event) => {
                    const time = event.target.value;
                    setReminderTime(time);
                    if (appData.reminder?.enabled) setAppData((prev) => ({
                      ...prev, reminder: { ...prev.reminder, time, enabled: Boolean(time) }
                    }));
                  }} className="rounded-lg bg-[#151718] text-[#ECEAE4] px-2 py-1.5" />
                </label>
                {appData.reminder?.enabled && <button type="button" className="text-[12px] text-[#AB98FF]" onClick={async () => {
                  try {
                    if (!(await showSableNotification(true))) showToast('Notifications are unavailable here');
                  } catch { showToast('Could not show notification'); }
                }}>Send test notification</button>}
              </div>

              {/* On-Device Storage Summary Card */}
              <div className="p-3.5 mb-3 rounded-2xl bg-[#1B1D1F] border border-white/[0.06]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#222528] border border-white/[0.06] flex items-center justify-center text-[#AB98FF] shrink-0">
                      <HardDrive className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-[#ECEAE4] truncate">
                        Stored on device
                      </div>
                      <div className="text-[11px] text-[#8A8D8F] font-mono tabular-nums">
                        Week {weekInfo.weekNumber} · Started {formatShortDate(appData.startedAt)}
                      </div>
                    </div>
                  </div>

                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#151718] border border-white/[0.05] text-[11px] text-[#AB98FF] shrink-0">
                    Local
                  </span>
                </div>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".glb,.gltf"
                onChange={handleModelFileChange}
                className="hidden"
              />

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full px-4 py-3.5 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] flex items-center justify-between text-[14px] text-[#ECEAE4] hover:bg-[#222528] transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Upload className="w-4 h-4 text-[#AB98FF]" />
                    Load 3D Model (.glb)
                  </span>
                  {(customModelName || bundledModelName) && (
                    <span className="text-[11px] text-[#8A8D8F] truncate max-w-[130px]">
                      {customModelName || bundledModelName}
                    </span>
                  )}
                </button>

                {customModelUrl && <button type="button"
                  onClick={() => setAppData((prev) => ({ ...prev, customModelEnabled: !prev.customModelEnabled }))}
                  className="w-full px-4 py-3 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] text-left text-[13px] text-[#D4CAFF]">
                  {appData.customModelEnabled ? 'Use NYX figure' : 'Use saved figure'}
                </button>}
                {customModelUrl && (
                  <button
                    type="button"
                    onClick={handleResetModel}
                    className="w-full px-4 py-3 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] flex items-center gap-2.5 text-[13px] text-[#8A8D8F] hover:text-[#ECEAE4] transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Reset to Default Figure
                  </button>
                )}

                <div className="h-px bg-white/[0.06] my-1" />

                <button
                  type="button"
                  onClick={handleClearAllData}
                  className="w-full px-4 py-3 rounded-2xl bg-[#1B1D1F] border border-white/[0.06] flex items-center gap-2.5 text-[13px] text-[#C4746E] hover:bg-[#222528] transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  Clear All Data & Profile
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* BOTTOM SHEET: EDIT PROFILE                                       */}
        {/* ================================================================ */}
        {showProfileSheet && (
          <div
            className="fixed inset-0 z-50 pointer-events-auto flex items-end justify-center bg-black/60"
            onClick={() => setShowProfileSheet(false)}
          >
            <div
              className="w-full max-w-[430px] max-h-[90vh] overflow-y-auto p-5 pb-7 rounded-t-3xl bg-[#151718] border-t border-white/[0.08] no-scrollbar"
              onClick={(e) => e.stopPropagation()}
            >
              <ProfileSetupForm
                mode="edit"
                initialValues={{
                  name: appData.profile.name,
                  age: appData.profile.age,
                  height: appData.profile.height,
                  weight: latestWeight ?? appData.profile.startingWeight,
                  goal: appData.profile.goal,
                }}
                onSubmit={(values) => handleSaveProfile(values, { isOnboarding: false })}
                onCancel={() => setShowProfileSheet(false)}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
