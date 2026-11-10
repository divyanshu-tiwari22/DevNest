const { z } = require('zod');

const userCreateSchema = z.object({
  email: z.string({ required_error: 'email is required' }).email('Invalid email format'),
  username: z.string({ required_error: 'username is required' }).min(1, 'username is required'),
  name: z.string().optional().default(''),
  password: z.string({ required_error: 'password is required' }).min(1, 'password is required'),
  github_username: z.string().optional().default(''),
});

const userUpdateSchema = z.object({
  email: z.string().email('Invalid email format').optional(),
  username: z.string().min(1).optional(),
  name: z.string().optional(),
  github_username: z.string().optional(),
});

const loginSchema = z.object({
  username: z.string({ required_error: 'username and password are required' }).min(1),
  password: z.string({ required_error: 'username and password are required' }).min(1),
});

const organizationCreateSchema = z.object({
  name: z.string({ required_error: 'name is required' }).min(1, 'name is required'),
  description: z.string().optional().default(''),
});

const addMemberSchema = z.object({
  username: z.string({ required_error: 'username is required' }).min(1, 'username is required'),
  role: z.string({ required_error: 'role is required' }).min(1, 'role is required'),
});

const projectCreateSchema = z.object({
  org_id: z.coerce.number().int().positive(),
  name: z.string({ required_error: 'name is required' }).min(1, 'name is required'),
  description: z.string().optional().default(''),
});

const taskCreateSchema = z.object({
  org_id: z.coerce.number().int().positive(),
  project_id: z.coerce.number().int().positive().nullable().optional(),
  assignee_id: z.coerce.number().int().positive().nullable().optional(),
  title: z.string({ required_error: 'title is required' }).min(1, 'title is required'),
  description: z.string().optional().default(''),
  status: z.string().optional().default(''),
  priority: z.string().optional().default(''),
  due_at: z.string().nullable().optional(),
});

const taskUpdateSchema = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  status: z.string().optional(),
  priority: z.string().optional(),
  project_id: z.coerce.number().int().positive().nullable().optional(),
  assignee_id: z.coerce.number().int().positive().nullable().optional(),
  due_at: z.string().nullable().optional(),
});

const repositoryConnectSchema = z.object({
  org_id: z.coerce.number().int().positive(),
  full_name: z.string({ required_error: 'full_name is required' }).min(1, 'full_name is required'),
  description: z.string().optional().default(''),
  language: z.string().optional().default(''),
  importance: z.coerce.number().int().optional().default(0),
});

const issueCreateSchema = z.object({
  title: z.string({ required_error: 'title is required' }).min(1, 'title is required'),
  body: z.string().optional().default(''),
  labels: z.string().optional().default(''),
  author_login: z.string().optional().default(''),
});

const issueUpdateSchema = z.object({
  state: z.string().optional(),
  labels: z.string().optional(),
  ai_category: z.string().optional(),
  ai_priority: z.string().optional(),
});

const inboxUpdateSchema = z.object({
  action: z.string({ required_error: 'action is required' }).min(1, 'action is required'),
  snooze_hours: z.coerce.number().int().optional().default(4),
});

const webhookSimulateSchema = z.object({
  repo_id: z.coerce.number().int().nonnegative(),
  event_type: z.string({ required_error: 'event_type is required' }).min(1, 'event_type is required'),
  action: z.string().optional().default(''),
  title: z.string().optional().default(''),
  duplicate: z.boolean().optional().default(false),
});

const jobTriggerSchema = z.object({
  job_type: z.string({ required_error: 'job_type is required' }).min(1, 'job_type is required'),
  repo_id: z.coerce.number().int().nonnegative().optional().default(0),
  issue_id: z.coerce.number().int().nonnegative().optional().default(0),
  simulate_fail: z.boolean().optional().default(false),
});

function toUserResponse(user) {
  if (!user) return null;
  const plain = typeof user.get === 'function' ? user.get({ plain: true }) : user;
  return {
    id: plain.id,
    email: plain.email,
    username: plain.username,
    name: plain.name || '',
    github_username: plain.github_username || '',
    avatar_url: plain.avatar_url || '',
    created_at: plain.created_at,
  };
}

function validateBody(schema, body) {
  const result = schema.safeParse(body);
  if (!result.success) {
    const messages = result.error.errors.map((e) => `${e.path.join('.') || 'body'}: ${e.message}`);
    return { ok: false, detail: messages.join('; ') };
  }
  return { ok: true, data: result.data };
}

module.exports = {
  userCreateSchema,
  userUpdateSchema,
  loginSchema,
  organizationCreateSchema,
  addMemberSchema,
  projectCreateSchema,
  taskCreateSchema,
  taskUpdateSchema,
  repositoryConnectSchema,
  issueCreateSchema,
  issueUpdateSchema,
  inboxUpdateSchema,
  webhookSimulateSchema,
  jobTriggerSchema,
  toUserResponse,
  validateBody,
};

