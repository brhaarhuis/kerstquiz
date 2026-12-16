export type AnswerType = "multiple_choice" | "open";
export type MediaType = "none" | "image" | "audio" | "video" | "youtube";
export type Difficulty = "makkelijk" | "gemiddeld" | "moeilijk";
export type Phase = "lobby" | "theme_intro" | "question" | "closed" | "reveal" | "leaderboard" | "final";
export type Verdict = "correct" | "half" | "wrong";

export interface Quiz {
  id: string;
  title: string;
  description: string;
  default_time_limit: number;
  speed_bonus_enabled: boolean;
  speed_bonus_max: number;
  created_at: string;
  updated_at: string;
}

export interface Theme {
  id: string;
  quiz_id: string;
  title: string;
  subtitle: string;
  position: number;
}

export interface Question {
  id: string;
  theme_id: string;
  position: number;
  answer_type: AnswerType;
  prompt: string;
  options: string[];
  correct_index: number | null;
  correct_answer: string;
  accepted_answers: string[];
  media_type: MediaType;
  media_url: string;
  media_on_phone: boolean;
  points: number;
  time_limit: number | null;
  difficulty: Difficulty;
  explanation: string;
  source: string;
}

export interface GameSession {
  id: string;
  quiz_id: string | null;
  quiz_title: string;
  code: string;
  status: "active" | "finished";
  phase: Phase;
  theme_index: number;
  question_index: number;
  current_question_id: string | null;
  question_started_at: string | null;
  question_deadline: string | null;
  paused: boolean;
  paused_remaining_ms: number | null;
  locked: boolean;
  require_approval: boolean;
  speed_bonus_enabled: boolean;
  speed_bonus_max: number;
  default_time_limit: number;
  final_step: number;
  board_previous: Record<string, number>;
  board_current: Record<string, number>;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
}

export interface Player {
  id: string;
  session_id: string;
  name: string;
  status: "pending" | "active" | "kicked";
  score: number;
  correct_count: number;
  joined_at: string;
}

export interface HostAnswer {
  id: string;
  player_id: string;
  player_name: string;
  choice_index: number | null;
  text_answer: string | null;
  elapsed_ms: number;
  is_correct: boolean | null;
  verdict: Verdict | null;
  points: number;
}

export interface ThemeSummary {
  id: string;
  title: string;
  subtitle: string;
  index: number;
  question_count: number;
}

export interface HostState {
  server_now: string;
  session: GameSession;
  themes: ThemeSummary[];
  players: Player[];
  played: { question_id: string; status: string }[];
  question?: Question & { time_limit_ms: number; status: string };
  answers?: HostAnswer[];
}

export interface PlayerState {
  server_now: string;
  session: {
    id: string;
    code: string;
    title: string;
    status: "active" | "finished";
    phase: Phase;
    paused: boolean;
    theme_index: number;
    question_index: number;
    theme_count: number;
    final_step: number;
    question_deadline: string | null;
    paused_remaining_ms: number | null;
  };
  player: {
    id: string;
    name: string;
    status: "pending" | "active" | "kicked";
    score: number;
    correct_count: number;
    rank: number;
    total_players: number;
  };
  theme?: { title: string; subtitle: string; question_count: number };
  question?: {
    id: string;
    answer_type: AnswerType;
    prompt: string;
    options: string[];
    media_type: "image" | "none";
    media_url: string;
    media_on_screen: boolean;
    time_limit_ms: number;
    status: string;
  };
  my_answer?: { choice_index: number | null; text_answer: string | null; elapsed_ms: number };
  reveal?: {
    correct_index: number | null;
    correct_answer: string;
    explanation: string;
    skipped: boolean;
    is_correct: boolean | null;
    verdict: Verdict | null;
    points: number;
  };
  top?: { name: string; score: number }[];
}
