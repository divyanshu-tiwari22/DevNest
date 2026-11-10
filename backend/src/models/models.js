const { DataTypes } = require('sequelize');

// Holds active Sequelize models after connectDatabase() initializes them
const models = {};

function intGetter(field) {
  return function () {
    const val = this.getDataValue(field);
    return val === null || val === undefined ? null : Number(val);
  };
}

/**
 * Defines all 14 DevPulse database tables in Sequelize.
 * Column names and JSON outputs match the existing PostgreSQL schema and frontend TypeScript interfaces.
 */
function initModels(sequelize) {
  const User = sequelize.define(
    'User',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      email: { type: DataTypes.STRING(255), allowNull: false },
      username: { type: DataTypes.STRING(50), allowNull: false },
      name: { type: DataTypes.STRING(120), defaultValue: '' },
      password_hash: { type: DataTypes.STRING(255), allowNull: false },
      github_username: { type: DataTypes.STRING(100), defaultValue: '' },
      avatar_url: { type: DataTypes.STRING(500), defaultValue: '' },
    },
    {
      tableName: 'users',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: false,
      indexes: [
        { name: 'idx_users_email_unique', unique: true, fields: ['email'] },
        { name: 'idx_users_username_unique', unique: true, fields: ['username'] },
        { fields: ['created_at'] },
      ],
    }
  );

  // Never leak password_hash in serialized JSON responses
  User.prototype.toJSON = function () {
    const values = { ...this.get() };
    delete values.password_hash;
    return values;
  };

  const Organization = sequelize.define(
    'Organization',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      slug: { type: DataTypes.STRING(120), allowNull: false },
      description: { type: DataTypes.STRING(500), defaultValue: '' },
    },
    {
      tableName: 'organizations',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: false,
      indexes: [{ name: 'idx_organizations_slug_unique', unique: true, fields: ['slug'] }],
    }
  );

  const OrganizationMember = sequelize.define(
    'OrganizationMember',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      org_id: { type: DataTypes.INTEGER, allowNull: false },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      role: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'member' },
    },
    {
      tableName: 'organization_members',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: false,
      indexes: [
        { name: 'idx_org_members_org_user_unique', unique: true, fields: ['org_id', 'user_id'] },
        { fields: ['user_id'] },
      ],
    }
  );

  const Project = sequelize.define(
    'Project',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      org_id: { type: DataTypes.INTEGER, allowNull: false },
      name: { type: DataTypes.STRING(120), allowNull: false },
      description: { type: DataTypes.STRING(500), defaultValue: '' },
      status: { type: DataTypes.STRING(30), defaultValue: 'active' },
    },
    {
      tableName: 'projects',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: false,
      indexes: [{ fields: ['org_id'] }],
    }
  );

  const Repository = sequelize.define(
    'Repository',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      github_id: {
        type: DataTypes.BIGINT,
        allowNull: false,
        get: intGetter('github_id'),
      },
      org_id: { type: DataTypes.INTEGER, allowNull: false },
      project_id: { type: DataTypes.INTEGER, allowNull: true },
      full_name: { type: DataTypes.STRING(255), allowNull: false },
      name: { type: DataTypes.STRING(120), allowNull: false },
      owner: { type: DataTypes.STRING(120), allowNull: false },
      description: { type: DataTypes.STRING(500), defaultValue: '' },
      default_branch: { type: DataTypes.STRING(80), defaultValue: 'main' },
      html_url: { type: DataTypes.STRING(500), defaultValue: '' },
      language: { type: DataTypes.STRING(60), defaultValue: '' },
      stars: { type: DataTypes.INTEGER, defaultValue: 0 },
      open_issues_count: { type: DataTypes.INTEGER, defaultValue: 0 },
      open_prs_count: { type: DataTypes.INTEGER, defaultValue: 0 },
      ci_reliability: { type: DataTypes.DOUBLE, defaultValue: 100.0 },
      importance: { type: DataTypes.INTEGER, defaultValue: 15 },
      last_synced_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: 'repositories',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: false,
      indexes: [
        { name: 'idx_repositories_github_id_unique', unique: true, fields: ['github_id'] },
        { fields: ['org_id'] },
        { fields: ['full_name'] },
      ],
    }
  );

  const Issue = sequelize.define(
    'Issue',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      repo_id: { type: DataTypes.INTEGER, allowNull: false },
      github_id: {
        type: DataTypes.BIGINT,
        allowNull: false,
        get: intGetter('github_id'),
      },
      number: { type: DataTypes.INTEGER, allowNull: false },
      title: { type: DataTypes.STRING(300), allowNull: false },
      body: { type: DataTypes.TEXT, defaultValue: '' },
      state: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'open' },
      labels: { type: DataTypes.STRING(500), defaultValue: '' },
      assignee_id: { type: DataTypes.INTEGER, allowNull: true },
      author_login: { type: DataTypes.STRING(100), defaultValue: '' },
      ai_category: { type: DataTypes.STRING(60), defaultValue: '' },
      ai_priority: { type: DataTypes.STRING(30), defaultValue: '' },
      ai_summary: { type: DataTypes.TEXT, defaultValue: '' },
      opened_at: { type: DataTypes.DATE, allowNull: false },
      closed_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: 'issues',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: 'updated_at',
      indexes: [
        { name: 'idx_issues_repo_state', fields: ['repo_id', 'state'] },
        { fields: ['github_id'] },
        { fields: ['assignee_id'] },
      ],
    }
  );

  const PullRequest = sequelize.define(
    'PullRequest',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      repo_id: { type: DataTypes.INTEGER, allowNull: false },
      github_id: {
        type: DataTypes.BIGINT,
        allowNull: false,
        get: intGetter('github_id'),
      },
      number: { type: DataTypes.INTEGER, allowNull: false },
      title: { type: DataTypes.STRING(300), allowNull: false },
      body: { type: DataTypes.TEXT, defaultValue: '' },
      author_id: { type: DataTypes.INTEGER, allowNull: true },
      author_login: { type: DataTypes.STRING(100), defaultValue: '' },
      requested_reviewer: { type: DataTypes.STRING(100), defaultValue: '' },
      state: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'open' },
      draft: { type: DataTypes.BOOLEAN, defaultValue: false },
      files_changed: { type: DataTypes.INTEGER, defaultValue: 1 },
      additions: { type: DataTypes.INTEGER, defaultValue: 0 },
      deletions: { type: DataTypes.INTEGER, defaultValue: 0 },
      ci_state: { type: DataTypes.STRING(30), defaultValue: 'success' },
      ai_summary: { type: DataTypes.TEXT, defaultValue: '' },
      ai_risk_notes: { type: DataTypes.TEXT, defaultValue: '' },
      opened_at: { type: DataTypes.DATE, allowNull: false },
      first_review_at: { type: DataTypes.DATE, allowNull: true },
      merged_at: { type: DataTypes.DATE, allowNull: true },
      closed_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: 'pull_requests',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: false,
      indexes: [
        { name: 'idx_prs_repo_state_created', fields: ['repo_id', 'state', 'created_at'] },
        { fields: ['github_id'] },
        { fields: ['author_id'] },
      ],
    }
  );

  const Review = sequelize.define(
    'Review',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      pr_id: { type: DataTypes.INTEGER, allowNull: false },
      github_id: {
        type: DataTypes.BIGINT,
        allowNull: true,
        get: intGetter('github_id'),
      },
      reviewer_id: { type: DataTypes.INTEGER, allowNull: true },
      reviewer_login: { type: DataTypes.STRING(100), defaultValue: '' },
      state: { type: DataTypes.STRING(40), allowNull: false },
      body: { type: DataTypes.TEXT, defaultValue: '' },
      submitted_at: { type: DataTypes.DATE, allowNull: false },
    },
    {
      tableName: 'reviews',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: false,
      indexes: [{ fields: ['pr_id'] }, { fields: ['github_id'] }, { fields: ['reviewer_id'] }],
    }
  );

  const GitHubEvent = sequelize.define(
    'GitHubEvent',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      repo_id: { type: DataTypes.INTEGER, defaultValue: 0 },
      event_type: { type: DataTypes.STRING(80), allowNull: false },
      delivery_id: { type: DataTypes.STRING(120), allowNull: false },
      action: { type: DataTypes.STRING(80), defaultValue: '' },
      payload_ref: { type: DataTypes.TEXT, defaultValue: '' },
      processed: { type: DataTypes.BOOLEAN, defaultValue: false },
      processed_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: 'github_events',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: false,
      indexes: [
        { name: 'idx_github_events_delivery_id_unique', unique: true, fields: ['delivery_id'] },
        { fields: ['repo_id'] },
        { fields: ['event_type'] },
      ],
    }
  );

  const Task = sequelize.define(
    'Task',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      org_id: { type: DataTypes.INTEGER, allowNull: false },
      project_id: { type: DataTypes.INTEGER, allowNull: true },
      assignee_id: { type: DataTypes.INTEGER, allowNull: true },
      title: { type: DataTypes.STRING(255), allowNull: false },
      description: { type: DataTypes.TEXT, defaultValue: '' },
      status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'todo' },
      priority: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'medium' },
      due_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: 'tasks',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: 'updated_at',
      indexes: [
        { fields: ['org_id'] },
        { fields: ['project_id'] },
        { name: 'idx_tasks_assignee_status_due', fields: ['assignee_id', 'status', 'due_at'] },
      ],
    }
  );

  const InboxItem = sequelize.define(
    'InboxItem',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      org_id: { type: DataTypes.INTEGER, allowNull: false },
      repo_id: { type: DataTypes.INTEGER, allowNull: true },
      repo_full_name: { type: DataTypes.STRING(255), defaultValue: '' },
      signal_type: { type: DataTypes.STRING(50), allowNull: false },
      title: { type: DataTypes.STRING(300), allowNull: false },
      subtitle: { type: DataTypes.STRING(500), defaultValue: '' },
      source_url: { type: DataTypes.STRING(500), defaultValue: '' },
      ref_type: { type: DataTypes.STRING(40), defaultValue: '' },
      ref_id: { type: DataTypes.INTEGER, defaultValue: 0 },
      status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'unread' },
      priority_score: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      urgency_score: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      age_weight: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      direct_assignment_score: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      blocking_factor: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      repo_weight: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      explanation: { type: DataTypes.STRING(500), defaultValue: '' },
      snoozed_until: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: 'inbox_items',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: 'updated_at',
      indexes: [
        { fields: ['user_id'] },
        { fields: ['org_id'] },
        { fields: ['signal_type'] },
        { fields: ['status'] },
        { fields: ['priority_score'] },
      ],
    }
  );

  const Notification = sequelize.define(
    'Notification',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      event_id: { type: DataTypes.INTEGER, allowNull: true },
      title: { type: DataTypes.STRING(255), allowNull: false },
      message: { type: DataTypes.STRING(500), defaultValue: '' },
      type: { type: DataTypes.STRING(50), defaultValue: 'info' },
      link: { type: DataTypes.STRING(500), defaultValue: '' },
      read_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: 'notifications',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: false,
      indexes: [{ name: 'idx_notifications_user_read_created', fields: ['user_id', 'read_at', 'created_at'] }],
    }
  );

  const DailyMetric = sequelize.define(
    'DailyMetric',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      repo_id: { type: DataTypes.INTEGER, allowNull: false },
      metric_date: { type: DataTypes.STRING(20), allowNull: false },
      metric_name: { type: DataTypes.STRING(80), allowNull: false },
      value: { type: DataTypes.DOUBLE, allowNull: false, defaultValue: 0 },
    },
    {
      tableName: 'daily_metrics',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: false,
      indexes: [
        { name: 'idx_daily_metrics_repo_date', fields: ['repo_id', 'metric_date'] },
        { fields: ['metric_name'] },
      ],
    }
  );

  const JobRun = sequelize.define(
    'JobRun',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      job_type: { type: DataTypes.STRING(80), allowNull: false },
      payload: { type: DataTypes.TEXT, defaultValue: '' },
      status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'queued' },
      attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      max_attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 3 },
      error: { type: DataTypes.TEXT, defaultValue: '' },
      next_retry_at: { type: DataTypes.DATE, allowNull: true },
      started_at: { type: DataTypes.DATE, allowNull: true },
      finished_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: 'job_runs',
      timestamps: true,
      createdAt: 'created_at',
      updatedAt: false,
      indexes: [
        { fields: ['job_type'] },
        { name: 'idx_job_runs_status_retry', fields: ['status', 'next_retry_at'] },
      ],
    }
  );

  Object.assign(models, {
    User,
    Organization,
    OrganizationMember,
    Project,
    Repository,
    Issue,
    PullRequest,
    Review,
    GitHubEvent,
    Task,
    InboxItem,
    Notification,
    DailyMetric,
    JobRun,
  });

  return models;
}

module.exports = {
  initModels,
  models,
};

