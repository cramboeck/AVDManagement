CREATE TABLE "standard_attestations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"msp_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"catalog_id" varchar(40) NOT NULL,
	"catalog_version" varchar(20) NOT NULL,
	"measure_id" varchar(20) NOT NULL,
	"status" varchar(20) NOT NULL,
	"comment" text NOT NULL,
	"evidence_ref" varchar(500),
	"valid_until" timestamp with time zone,
	"attested_by" uuid NOT NULL,
	"attested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "standard_attestations" ADD CONSTRAINT "standard_attestations_msp_id_msp_organizations_id_fk" FOREIGN KEY ("msp_id") REFERENCES "public"."msp_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_attestations" ADD CONSTRAINT "standard_attestations_tenant_id_managed_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."managed_tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_attestations" ADD CONSTRAINT "standard_attestations_attested_by_msp_users_id_fk" FOREIGN KEY ("attested_by") REFERENCES "public"."msp_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "standard_attestations_tenant_measure" ON "standard_attestations" USING btree ("tenant_id","catalog_id","measure_id");