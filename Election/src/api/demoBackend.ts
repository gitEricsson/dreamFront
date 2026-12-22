/**
 * In-browser stand-in for the Election backend, used when VITE_DEMO_MODE=true
 * (e.g. the static Netlify showcase). It mirrors the REST endpoints the UI
 * calls and keeps all data in localStorage, so every visitor gets their own
 * working copy seeded with sample elections.
 */
import { AxiosError, AxiosHeaders } from 'axios';
import type {
  AxiosAdapter,
  AxiosResponse,
  InternalAxiosRequestConfig,
} from 'axios';
import type {
  CastVoteInput,
  CreateElectionInput,
  Election,
  ElectionResults,
  RegisterUserInput,
  User,
  Winner,
} from './types';

type StoredElection = Election & { creatorId: string; startDate: string };
type Vote = { userId: string; electionId: string; optionId: string };
type Db = { users: User[]; elections: StoredElection[]; votes: Vote[] };

const STORAGE_KEY = 'election.demoDb.v1';

function id(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function isoDate(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function seed(): Db {
  const admin: User = { id: id(), name: 'Demo Admin', email: 'admin@demo.election' };
  const voters: User[] = ['Ada', 'Tunde', 'Chioma', 'Musa', 'Grace', 'Ifeoma'].map(
    (name) => ({ id: id(), name, email: `${name.toLowerCase()}@demo.election` }),
  );

  const opt = (name: string) => ({ id: id(), name });
  const mk = (
    title: string,
    description: string,
    status: Election['status'],
    start: number,
    end: number,
    options: string[],
  ): StoredElection => ({
    id: id(),
    title,
    description,
    status,
    creatorId: admin.id,
    startDate: isoDate(start),
    endDate: isoDate(end),
    options: options.map(opt),
  });

  const president = mk(
    'Student Union President',
    'Pick who leads the student union for the next session.',
    'STARTED',
    -2,
    5,
    ['Amaka Obi', 'David Bello', 'Sarah Yusuf'],
  );
  const mascot = mk(
    'Team Mascot',
    'Vote for the new mascot of the football team.',
    'ENDED',
    -14,
    -7,
    ['Eagle', 'Lion', 'Falcon'],
  );
  const lunch = mk(
    'Friday Lunch Menu',
    'What should the cafeteria serve this Friday?',
    'PENDING',
    1,
    3,
    ['Jollof rice', 'Pasta', 'Shawarma'],
  );

  const votes: Vote[] = [];
  const cast = (e: StoredElection, picks: number[]) =>
    picks.forEach((p, i) =>
      votes.push({ userId: voters[i].id, electionId: e.id, optionId: e.options[p].id }),
    );
  cast(president, [0, 1, 0, 2, 0]);
  cast(mascot, [1, 1, 0, 1, 2, 1]);

  return { users: [admin, ...voters], elections: [president, mascot, lunch], votes };
}

function load(): Db {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as Db;
  } catch {
    // fall through to a fresh seed
  }
  const db = seed();
  save(db);
  return db;
}

function save(db: Db) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // storage unavailable (private mode) — data lives for this page only
  }
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const fail = (message: string, status = 400): never => {
  throw new HttpError(status, message);
};

function publicElection(e: StoredElection): Election {
  return {
    id: e.id,
    title: e.title,
    description: e.description,
    status: e.status,
    endDate: e.endDate,
    options: e.options,
  };
}

function findElection(db: Db, electionId: string): StoredElection {
  return db.elections.find((e) => e.id === electionId) ?? fail('Election not found', 404);
}

function requireCreator(e: StoredElection, userId: string | null) {
  if (!userId || e.creatorId !== userId) {
    fail('Only the creator of this election can do that', 403);
  }
}

function tally(db: Db, e: StoredElection): Record<string, number> {
  const counts: Record<string, number> = {};
  e.options.forEach((o) => (counts[o.name] = 0));
  db.votes
    .filter((v) => v.electionId === e.id)
    .forEach((v) => {
      const o = e.options.find((x) => x.id === v.optionId);
      if (o) counts[o.name] += 1;
    });
  return counts;
}

function leader(db: Db, e: StoredElection) {
  const counts = tally(db, e);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  const top = [...e.options].sort((a, b) => counts[b.name] - counts[a.name])[0];
  return top;
}

function parseBody<T>(data: unknown): T {
  if (typeof data === 'string') return (data ? JSON.parse(data) : {}) as T;
  return (data ?? {}) as T;
}

function route(method: string, url: URL, body: unknown): unknown {
  const db = load();
  const path = url.pathname.replace(/\/+$/, '');
  const userId = url.searchParams.get('userId');
  let m: RegExpMatchArray | null;

  // ── Users ──────────────────────────────────────────────────────────────
  if (method === 'post' && path === '/api/users') {
    const input = parseBody<RegisterUserInput>(body);
    const name = input.name?.trim();
    const email = input.email?.trim().toLowerCase();
    if (!name || !email) fail('Name and email are required');
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      fail('A user with this email already exists');
    }
    const user: User = { id: id(), name: name!, email: email! };
    db.users.push(user);
    save(db);
    return user;
  }
  if (method === 'get' && (m = path.match(/^\/api\/users\/email\/(.+)$/))) {
    const email = decodeURIComponent(m[1]).trim().toLowerCase();
    return (
      db.users.find((u) => u.email.toLowerCase() === email) ??
      fail('No user found with that email. Register first.')
    );
  }

  // ── Elections ──────────────────────────────────────────────────────────
  if (method === 'get' && path === '/api/elections') {
    return db.elections.map(publicElection);
  }
  if (method === 'post' && path === '/api/elections') {
    const input = parseBody<CreateElectionInput>(body);
    if (!db.users.some((u) => u.id === input.creatorId)) fail('Unknown creator');
    if (!input.title?.trim()) fail('Title is required');
    const options = (input.options ?? []).map((o) => o.trim()).filter(Boolean);
    if (options.length < 2) fail('An election needs at least two options');
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) {
      fail('Options must be unique');
    }
    if (input.endDate && input.startDate && input.endDate < input.startDate) {
      fail('End date must be after the start date');
    }
    const election: StoredElection = {
      id: id(),
      title: input.title.trim(),
      description: input.description?.trim() ?? '',
      status: 'PENDING',
      creatorId: input.creatorId,
      startDate: input.startDate,
      endDate: input.endDate,
      options: options.map((name) => ({ id: id(), name })),
    };
    db.elections.unshift(election);
    save(db);
    return publicElection(election);
  }
  if (method === 'patch' && (m = path.match(/^\/api\/elections\/([^/]+)\/(start|end)$/))) {
    const e = findElection(db, m[1]);
    requireCreator(e, userId);
    if (m[2] === 'start') {
      if (e.status !== 'PENDING') fail('Only pending elections can be started');
      e.status = 'STARTED';
    } else {
      if (e.status !== 'STARTED') fail('Only running elections can be ended');
      e.status = 'ENDED';
    }
    save(db);
    return publicElection(e);
  }
  if (method === 'delete' && (m = path.match(/^\/api\/elections\/([^/]+)$/))) {
    const e = findElection(db, m[1]);
    requireCreator(e, userId);
    db.elections = db.elections.filter((x) => x.id !== e.id);
    db.votes = db.votes.filter((v) => v.electionId !== e.id);
    save(db);
    return null;
  }

  // ── Votes ──────────────────────────────────────────────────────────────
  if (method === 'post' && path === '/api/votes') {
    const input = parseBody<CastVoteInput>(body);
    if (!db.users.some((u) => u.id === input.userId)) fail('Unknown voter');
    const e = findElection(db, input.electionId);
    if (e.status !== 'STARTED') fail('Voting is only open while the election is running');
    if (!e.options.some((o) => o.id === input.optionId)) fail('Invalid option');
    if (db.votes.some((v) => v.userId === input.userId && v.electionId === e.id)) {
      fail('You have already voted in this election');
    }
    db.votes.push({ userId: input.userId, electionId: e.id, optionId: input.optionId });
    save(db);
    return 'Vote cast successfully';
  }

  // ── Results ────────────────────────────────────────────────────────────
  if (method === 'get' && (m = path.match(/^\/api\/results\/([^/]+)\/winner$/))) {
    const e = findElection(db, m[1]);
    const top = leader(db, e) ?? fail('No votes have been cast yet');
    const winner: Winner = { id: top.id, electionId: e.id, name: top.name };
    return winner;
  }
  if (method === 'get' && (m = path.match(/^\/api\/results\/([^/]+)$/))) {
    const e = findElection(db, m[1]);
    const results: ElectionResults = {
      electionTitle: e.title,
      optionVotes: tally(db, e),
      winnerName: leader(db, e)?.name ?? 'No votes yet',
    };
    return results;
  }

  return fail(`Not found: ${method.toUpperCase()} ${path}`, 404);
}

export const demoAdapter: AxiosAdapter = async (
  config: InternalAxiosRequestConfig,
): Promise<AxiosResponse> => {
  // Small delay so loading states are visible, like a real network call.
  await new Promise((r) => setTimeout(r, 250));

  const url = new URL(config.url ?? '', 'http://demo.local');
  const method = (config.method ?? 'get').toLowerCase();
  const respond = (status: number, data: unknown): AxiosResponse => ({
    status,
    statusText: String(status),
    headers: new AxiosHeaders(),
    config,
    data,
  });

  try {
    const data = route(method, url, config.data);
    return respond(200, data);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Unexpected error';
    // The slices read `response.data.error` for 400/403 responses.
    const response = respond(status === 404 ? 400 : status, { error: message });
    throw new AxiosError(message, 'ERR_BAD_REQUEST', config, undefined, response);
  }
};
