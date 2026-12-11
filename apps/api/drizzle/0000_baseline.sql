CREATE TABLE "alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"rule_id" varchar(40) NOT NULL,
	"severity" varchar(10) NOT NULL,
	"status" varchar(20) DEFAULT 'open' NOT NULL,
	"fingerprint" varchar(64) NOT NULL,
	"title" varchar(255) NOT NULL,
	"summary" text NOT NULL,
	"user_id" varchar(36),
	"user_principal_name" varchar(255),
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"occurrences" integer DEFAULT 1 NOT NULL,
	"notified_at" timestamp with time zone,
	"acknowledged_by" uuid,
	"acknowledged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app_deployments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"package_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"intune_app_id" varchar(64),
	"content_version" varchar(64),
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"error" text,
	"job_id" uuid,
	"published_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app_packages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"manifest" jsonb NOT NULL,
	"status" varchar(30) DEFAULT 'draft' NOT NULL,
	"artifact" jsonb,
	"installer" jsonb,
	"build_log" text,
	"build_error" text,
	"detection_key_path" text,
	"latest_version" varchar(40),
	"latest_checked_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"tenant_id" uuid,
	"timestamp" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid NOT NULL,
	"action" varchar(100) NOT NULL,
	"target_type" varchar(50) NOT NULL,
	"target_id" text NOT NULL,
	"target_display_name" text,
	"before_state" jsonb,
	"after_state" jsonb,
	"result" varchar(20) NOT NULL,
	"error_message" text,
	"correlation_id" uuid NOT NULL,
	"ip_address" varchar(45),
	"user_agent" text,
	"prev_hash" varchar(64),
	"entry_hash" varchar(64)
);
--> statement-breakpoint
CREATE TABLE "build_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"package_id" uuid NOT NULL,
	"status" varchar(20) DEFAULT 'queued' NOT NULL,
	"worker_id" varchar(100),
	"claimed_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"log" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cve_explanations" (
	"cve_id" varchar(32) PRIMARY KEY NOT NULL,
	"language" varchar(8) NOT NULL,
	"model" varchar(64) NOT NULL,
	"input_hash" varchar(64) NOT NULL,
	"content" jsonb NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exchange_facts" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"payload" jsonb NOT NULL,
	"collected_at" timestamp with time zone NOT NULL,
	"worker_id" varchar(100) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exchange_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"operation" varchar(40) NOT NULL,
	"parameters" jsonb NOT NULL,
	"status" varchar(20) DEFAULT 'queued' NOT NULL,
	"worker_id" varchar(100),
	"claimed_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"log" text,
	"error" text,
	"result" jsonb,
	"job_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory_snapshots" (
	"tenant_id" uuid NOT NULL,
	"msp_id" uuid NOT NULL,
	"kind" varchar(40) NOT NULL,
	"status" varchar(20) NOT NULL,
	"payload" jsonb,
	"item_count" integer DEFAULT 0 NOT NULL,
	"synced_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"duration_ms" integer,
	"error" text,
	"unavailable" boolean DEFAULT false NOT NULL,
	CONSTRAINT "inventory_snapshots_tenant_id_kind_pk" PRIMARY KEY("tenant_id","kind")
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"type" varchar(100) NOT NULL,
	"payload" jsonb NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"priority" varchar(20) DEFAULT 'normal' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"result" jsonb,
	"error" jsonb,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"max_retries" integer DEFAULT 3 NOT NULL,
	"correlation_id" uuid NOT NULL,
	"parent_job_id" uuid,
	"preview" jsonb,
	"approvals" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"second_approval" jsonb
);
--> statement-breakpoint
CREATE TABLE "login_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"reason" varchar(50) NOT NULL,
	"oid_hash" varchar(64),
	"tenant_hash" varchar(64),
	"ip_hash" varchar(64)
);
--> statement-breakpoint
CREATE TABLE "managed_tenants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"microsoft_tenant_id" varchar(36) NOT NULL,
	"display_name" varchar(255) NOT NULL,
	"primary_domain" varchar(255) NOT NULL,
	"auth_method" varchar(20) NOT NULL,
	"connection_status" varchar(30) DEFAULT 'consent-required' NOT NULL,
	"missing_scopes" jsonb DEFAULT '[]'::jsonb,
	"onboarded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_sync_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"access_mode" varchar(20) DEFAULT 'full' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "msp_organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"slug" varchar(100) NOT NULL,
	"branding" jsonb,
	"custom_domain" varchar(255),
	"subscription_tier" varchar(50) DEFAULT 'starter' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"settings" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "msp_organizations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "msp_user_tenants" (
	"user_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "msp_user_tenants_user_id_tenant_id_pk" PRIMARY KEY("user_id","tenant_id")
);
--> statement-breakpoint
CREATE TABLE "msp_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"entra_object_id" varchar(36) NOT NULL,
	"email" varchar(255) NOT NULL,
	"display_name" varchar(255) NOT NULL,
	"role" varchar(20) DEFAULT 'readonly' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "software_blocklist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"kind" varchar(20) NOT NULL,
	"pattern" varchar(200) NOT NULL,
	"note" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entity_type" varchar(50) NOT NULL,
	"delta_token" text,
	"last_sync_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_sync_status" varchar(20) NOT NULL,
	"error_message" text
);
--> statement-breakpoint
CREATE TABLE "synced_host_pools" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"azure_resource_id" text NOT NULL,
	"azure_subscription_id" varchar(36) NOT NULL,
	"resource_group_name" varchar(90) NOT NULL,
	"name" varchar(255) NOT NULL,
	"friendly_name" varchar(255),
	"description" text,
	"host_pool_type" varchar(20) NOT NULL,
	"load_balancer_type" varchar(20) NOT NULL,
	"max_session_limit" integer DEFAULT 999999 NOT NULL,
	"preferred_app_group_type" varchar(30) NOT NULL,
	"validation_environment" boolean DEFAULT false NOT NULL,
	"start_vm_on_connect" boolean DEFAULT false NOT NULL,
	"custom_rdp_property" text,
	"personal_desktop_assignment_type" varchar(20),
	"vm_template" text,
	"session_host_count" integer DEFAULT 0 NOT NULL,
	"active_session_count" integer DEFAULT 0 NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "synced_host_pools_azure_resource_id_unique" UNIQUE("azure_resource_id")
);
--> statement-breakpoint
CREATE TABLE "synced_session_hosts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"host_pool_id" uuid NOT NULL,
	"azure_resource_id" text NOT NULL,
	"vm_resource_id" text,
	"name" varchar(255) NOT NULL,
	"status" varchar(50) NOT NULL,
	"health_status" varchar(30) NOT NULL,
	"allow_new_session" boolean DEFAULT true NOT NULL,
	"sessions" integer DEFAULT 0 NOT NULL,
	"assigned_user" varchar(255),
	"last_heartbeat" timestamp with time zone,
	"os_version" varchar(100),
	"sxs_stack_version" varchar(50),
	"last_update_time" timestamp with time zone,
	"status_timestamp" timestamp with time zone,
	"vm_id" varchar(100),
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "synced_session_hosts_azure_resource_id_unique" UNIQUE("azure_resource_id")
);
--> statement-breakpoint
CREATE TABLE "synced_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"microsoft_id" varchar(36) NOT NULL,
	"user_principal_name" varchar(255) NOT NULL,
	"display_name" varchar(255),
	"mail" varchar(255),
	"account_enabled" boolean,
	"created_at" timestamp with time zone,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"user_id" uuid NOT NULL,
	"msp_id" uuid NOT NULL,
	"ip_hash" varchar(32),
	"user_agent" varchar(200),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"idle_expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "user_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "winget_versions" (
	"package_id" varchar(128) PRIMARY KEY NOT NULL,
	"latest_version" varchar(40),
	"checked_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "worker_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"label" varchar(100) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "worker_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_tenant_id_managed_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."managed_tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_acknowledged_by_msp_users_id_fk" FOREIGN KEY ("acknowledged_by") REFERENCES "public"."msp_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_deployments" ADD CONSTRAINT "app_deployments_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_deployments" ADD CONSTRAINT "app_deployments_package_id_app_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."app_packages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_deployments" ADD CONSTRAINT "app_deployments_tenant_id_managed_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."managed_tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_packages" ADD CONSTRAINT "app_packages_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_packages" ADD CONSTRAINT "app_packages_created_by_msp_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."msp_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_entries" ADD CONSTRAINT "audit_entries_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_entries" ADD CONSTRAINT "audit_entries_tenant_id_managed_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."managed_tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_entries" ADD CONSTRAINT "audit_entries_user_id_msp_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."msp_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "build_jobs" ADD CONSTRAINT "build_jobs_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "build_jobs" ADD CONSTRAINT "build_jobs_package_id_app_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."app_packages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchange_facts" ADD CONSTRAINT "exchange_facts_tenant_id_managed_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."managed_tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchange_jobs" ADD CONSTRAINT "exchange_jobs_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchange_jobs" ADD CONSTRAINT "exchange_jobs_tenant_id_managed_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."managed_tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchange_jobs" ADD CONSTRAINT "exchange_jobs_created_by_msp_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."msp_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_snapshots" ADD CONSTRAINT "inventory_snapshots_tenant_id_managed_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."managed_tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_snapshots" ADD CONSTRAINT "inventory_snapshots_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_tenant_id_managed_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."managed_tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_created_by_msp_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."msp_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "managed_tenants" ADD CONSTRAINT "managed_tenants_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "msp_user_tenants" ADD CONSTRAINT "msp_user_tenants_user_id_msp_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."msp_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "msp_users" ADD CONSTRAINT "msp_users_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "software_blocklist" ADD CONSTRAINT "software_blocklist_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "software_blocklist" ADD CONSTRAINT "software_blocklist_created_by_msp_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."msp_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_states" ADD CONSTRAINT "sync_states_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_states" ADD CONSTRAINT "sync_states_tenant_id_managed_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."managed_tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "synced_host_pools" ADD CONSTRAINT "synced_host_pools_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "synced_host_pools" ADD CONSTRAINT "synced_host_pools_tenant_id_managed_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."managed_tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "synced_session_hosts" ADD CONSTRAINT "synced_session_hosts_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "synced_session_hosts" ADD CONSTRAINT "synced_session_hosts_tenant_id_managed_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."managed_tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "synced_session_hosts" ADD CONSTRAINT "synced_session_hosts_host_pool_id_synced_host_pools_id_fk" FOREIGN KEY ("host_pool_id") REFERENCES "public"."synced_host_pools"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "synced_users" ADD CONSTRAINT "synced_users_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "synced_users" ADD CONSTRAINT "synced_users_tenant_id_managed_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."managed_tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_msp_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."msp_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_tokens" ADD CONSTRAINT "worker_tokens_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_tokens" ADD CONSTRAINT "worker_tokens_created_by_msp_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."msp_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alerts_tenant_fingerprint" ON "alerts" USING btree ("tenant_id","fingerprint");--> statement-breakpoint
CREATE UNIQUE INDEX "app_deployments_package_tenant" ON "app_deployments" USING btree ("package_id","tenant_id");