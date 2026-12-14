import type { Key } from '@lichess-org/chessground/types';
import { read, write } from '@lichess-org/chessground/fen';

const PROMOTION_ROLE_MAP = {
  q: 'queen',
  r: 'rook',
  b: 'bishop',
  n: 'knight',
} as const;

export function asKey(square: string): Key {
  return square as Key;
}

function fileIndex(square: string): number {
  return square.charCodeAt(0) - 97;
}

function flipTurn(turn: string): 'w' | 'b' {
  return turn === 'b' ? 'w' : 'b';
}

export function applyUciToFen(fen: string, move?: string): string | null {
  if (!fen || !move || move.length < 4) return null;

  const [boardPart, activeColor = 'w', , , halfmove = '0', fullmove = '1'] = fen.trim().split(/\s+/);
  const from = move.slice(0, 2) as Key;
  const to = move.slice(2, 4) as Key;
  const promotion = move[4]?.toLowerCase() as keyof typeof PROMOTION_ROLE_MAP | undefined;
  const pieces = read(boardPart);
  const piece = pieces.get(from);

  if (!piece) return null;

  const nextPieces = new Map(pieces);
  nextPieces.delete(from);

  if (
    piece.role === 'pawn' &&
    from[0] !== to[0] &&
    !nextPieces.has(to)
  ) {
    const captureSquare = `${to[0]}${from[1]}` as Key;
    nextPieces.delete(captureSquare);
  }

  if (piece.role === 'king' && Math.abs(fileIndex(from) - fileIndex(to)) === 2) {
    const isKingSide = fileIndex(to) > fileIndex(from);
    const rookFrom = `${isKingSide ? 'h' : 'a'}${from[1]}` as Key;
    const rookTo = `${isKingSide ? 'f' : 'd'}${from[1]}` as Key;
    const rook = nextPieces.get(rookFrom);

    if (rook?.role === 'rook' && rook.color === piece.color) {
      nextPieces.delete(rookFrom);
      nextPieces.set(rookTo, rook);
    }
  }

  const movedPiece =
    promotion && piece.role === 'pawn'
      ? { ...piece, role: PROMOTION_ROLE_MAP[promotion] }
      : piece;

  nextPieces.set(to, movedPiece);

  return `${write(nextPieces)} ${flipTurn(activeColor)} - - ${halfmove} ${fullmove}`;
}

export function getDisplayFen(fen: string, initialMove?: string): string {
  return applyUciToFen(fen, initialMove) ?? fen;
}

export function uciLineToSan(fen: string, uciLine: string): string {
  void fen;
  if (!uciLine.trim()) return '';
  return uciLine;
}

export function getModelLogoPath(modelId: string): string | null {
  const provider = modelId.split('/')[0];
  
  const logoMap: Record<string, string> = {
    'x-ai': 'xai.svg',
    'google': 'google.svg',
    'openai': 'openai.svg',
    'anthropic': 'anthropic.svg',
    'mistralai': 'mistral.svg',
    'nex-agi': 'deepseek.svg',
    'deepseek': 'deepseek.svg',
    'xiaomi': 'xiaomimimo.svg',
    'allenai': 'ai2-color.svg',
    'z-ai': 'zai.svg',
    'qwen': 'qwen.svg',
    'meta': 'meta.svg',
    'meta-llama': 'meta.svg',
    'nvidia': 'nvidia-nemotron.svg',
    'moonshotai': 'moonshot.svg',
  };
  
  const logoFile = logoMap[provider];
  if (!logoFile) return null;
  
  return `/model_icons/${logoFile}`;
}

// Single-color black logos that need tinting to stay visible on the dark theme.
const MONOCHROME_LOGOS = new Set(['openai.svg', 'xai.svg', 'zai.svg', 'moonshot.svg']);

export function getModelLogoClass(logoPath: string): string {
  const file = logoPath.split('/').pop() ?? '';
  return MONOCHROME_LOGOS.has(file) ? 'model-icon model-logo-mono' : 'model-icon';
}

// Friendly display names for model providers / labs.
const PROVIDER_LABELS: Record<string, string> = {
  'x-ai': 'xAI',
  'google': 'Google',
  'openai': 'OpenAI',
  'anthropic': 'Anthropic',
  'mistralai': 'Mistral',
  'deepseek': 'DeepSeek',
  'nex-agi': 'DeepSeek',
  'xiaomi': 'Xiaomi',
  'allenai': 'AllenAI',
  'z-ai': 'Z.ai',
  'qwen': 'Qwen',
  'nvidia': 'NVIDIA',
  'moonshotai': 'Moonshot AI',
  'bytedance-seed': 'ByteDance',
  'stepfun': 'StepFun',
};

export function getModelProvider(modelId: string): string {
  return modelId.split('/')[0] ?? '';
}

export function getProviderLabel(modelId: string): string {
  const provider = getModelProvider(modelId);
  if (PROVIDER_LABELS[provider]) return PROVIDER_LABELS[provider];
  // Fall back to a title-cased version of the raw provider slug.
  return provider
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
