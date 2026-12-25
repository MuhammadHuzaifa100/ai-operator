ALTER TABLE "runs" DROP CONSTRAINT "runs_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "runs" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;