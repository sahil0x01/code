import { getModelSource, getPreferences, listConnections } from "@prefill/db";
import { PROVIDERS, suggestModels } from "@prefill/models";
import { PageHeader } from "@/components/dashboard/page-header";
import { buttonClass } from "@/components/ui/styles";
import { db } from "@/server/db";
import { requireSession } from "@/server/session";
import { DeleteAccount } from "./delete-account";
import { ModelSourceSection } from "./model-source";
import { ModelsSection } from "./models-section";
import { SettingsTopic } from "./section";
import { SettingsForm } from "./settings-form";
import { SettingsNav } from "./settings-nav";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
	const { user } = await requireSession();
	const [prefs, source, connections, ...lists] = await Promise.all([
		getPreferences(db, user.id),
		getModelSource(db, user.id),
		listConnections(db, user.id),
		...PROVIDERS.map(async ({ id }) => [id, await suggestModels(id)] as const),
	]);

	return (
		<div className="flex flex-col gap-6">
			<PageHeader title="Settings" description="Your account, notifications, models and data." />

			<div className="flex gap-10">
				<SettingsNav />

				<div className="@container flex min-w-0 max-w-3xl flex-1 flex-col">
					<SettingsForm
						name={user.name}
						email={user.email}
						notifyRunFinished={prefs.notifyRunFinished}
						notifyRunFailed={prefs.notifyRunFailed}
					/>

					<ModelSourceSection source={source} hasOwnModels={connections.length > 0} />

					<ModelsSection connections={connections} suggestions={Object.fromEntries(lists)} />

					<SettingsTopic id="data" title="Your data" description="Everything we store about you, as one JSON file.">
						<a href="/api/account/export" download className={`${buttonClass("secondary", "sm")} w-fit`}>
							Download my data
						</a>
					</SettingsTopic>

					<SettingsTopic
						id="delete"
						title="Delete account"
						description="Deletes your account, projects, chats and saved keys. This cannot be undone."
						danger
					>
						<DeleteAccount email={user.email} />
					</SettingsTopic>
				</div>
			</div>
		</div>
	);
}
