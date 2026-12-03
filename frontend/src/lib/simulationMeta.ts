import React from 'react';
import { Atom, FlaskConical, Dna, Globe, Calculator } from 'lucide-react';

export interface SimulationSubjectTheme {
  bgClass: string;
  textClass: string;
  badgeClass: string;
  pillClass: string;
  Icon: React.ComponentType<{ className?: string }>;
}

export const SIMULATION_SUBJECT_META: Record<string, SimulationSubjectTheme> = {
  physics: {
    bgClass: 'bg-gradient-to-br from-sky-50 to-blue-100 dark:from-sky-950/50 dark:to-blue-900/40',
    textClass: 'text-sky-600 dark:text-sky-400',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
    pillClass: 'bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300',
    Icon: Atom,
  },
  chemistry: {
    bgClass: 'bg-gradient-to-br from-purple-50 to-fuchsia-100 dark:from-purple-950/50 dark:to-fuchsia-900/40',
    textClass: 'text-purple-600 dark:text-purple-400',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
    pillClass: 'bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-300',
    Icon: FlaskConical,
  },
  biology: {
    bgClass: 'bg-gradient-to-br from-emerald-50 to-teal-100 dark:from-emerald-950/50 dark:to-teal-900/40',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    pillClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300',
    Icon: Dna,
  },
  earth: {
    bgClass: 'bg-gradient-to-br from-amber-50 to-orange-100 dark:from-amber-950/50 dark:to-orange-900/40',
    textClass: 'text-amber-600 dark:text-amber-400',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    pillClass: 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300',
    Icon: Globe,
  },
  mathematics: {
    bgClass: 'bg-gradient-to-br from-rose-50 to-pink-100 dark:from-rose-950/50 dark:to-pink-900/40',
    textClass: 'text-rose-600 dark:text-rose-400',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
    pillClass: 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300',
    Icon: Calculator,
  },
};

export const DEFAULT_SIMULATION_META: SimulationSubjectTheme = {
  bgClass: 'bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900',
  textClass: 'text-slate-600 dark:text-slate-300',
  badgeClass: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  pillClass: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
  Icon: FlaskConical,
};

export function getSimulationSubjectMeta(subject?: string | null): SimulationSubjectTheme {
  const key = (subject || '').toLowerCase().trim();
  if (key === 'earth science') return SIMULATION_SUBJECT_META.earth;
  return SIMULATION_SUBJECT_META[key] ?? DEFAULT_SIMULATION_META;
}
