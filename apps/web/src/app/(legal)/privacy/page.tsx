import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/legal-page";
import { site } from "@/lib/site";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
	return (
		<LegalPage title="Privacy Policy" updated="1 December 2026">
			<p>
				This policy explains what Prefill Code does with your data: the website,
				the waitlist, and the app that invited people sign in to.
			</p>

			<h2>Who is responsible</h2>
			<p>
				{site.legalName}, an individual based in India, is responsible for your
				data. You can reach us at {site.contactEmail}.
			</p>

			<h2>What we collect</h2>
			<ul>
				<li>
					<strong>Waitlist.</strong> The email address you enter, and the time
					you entered it.
				</li>
				<li>
					<strong>Your account.</strong> When you sign in with GitHub: your GitHub
					id, name, email and avatar, and a GitHub token we store encrypted. For
					each sign-in we keep your IP address and browser type, until you sign
					out or the session ends.
				</li>
				<li>
					<strong>Your work.</strong> The repositories you connect, your chats,
					messages and attached files, what each run did (the steps, commands and
					their output), its cost, your credit history, and project variables you
					add, which we store encrypted.
				</li>
				<li>
					<strong>GitHub account age.</strong> Before giving free credits to
					someone without an invite, we ask GitHub when the account was made. We
					do not store the answer.
				</li>
				<li>
					<strong>Error reports.</strong> When something breaks, the app sends
					a report to an error tracker we run on our own server: the error, where
					in our code it happened, the page address, and your browser type. It
					holds no cookies, account details or the content of your requests, and
					we remove known secret values before it is sent.
				</li>
				<li>
					<strong>Server logs.</strong> Like any website, our server records
					your IP address, the time, the page you asked for, and your browser
					type. We use this for security and to fix problems.
				</li>
			</ul>
			<p>
				We have no advertising and no analytics. Signing in sets a session
				cookie, which is needed for the app to work. The website saves your
				light or dark theme choice in your own browser, and that choice is
				never sent to us.
			</p>

			<h2>Why we use it</h2>
			<ul>
				<li>
					We use your waitlist email only to tell you when access opens. You
					gave it to us for that purpose, and we will not use it for anything
					else.
				</li>
				<li>
					We use your account and your work to run the service you asked for:
					to sign you in, do the tasks you give the agent, open pull requests,
					and charge credits.
				</li>
				<li>
					We use server logs to keep the site secure and working, which is a
					legitimate interest of ours.
				</li>
			</ul>

			<h2>Who handles it for us</h2>
			<ul>
				<li>
					<strong>Our own server</strong>, a rented virtual server in{" "}
					{site.hostingLocation}, runs the website, the database and the
					background worker that carries out your tasks, and keeps the logs.
				</li>
				<li>
					<strong>Agent37</strong> provides the temporary sandbox each run works
					in. Your repository, project variables and the commands the agent runs
					are there only while the run lasts.
				</li>
				<li>
					<strong>Venice</strong> serves our AI models. When you use one, your
					messages and the code and output the agent reads are sent to Venice to
					get its answer.
				</li>
				<li>
					<strong>Parallel</strong> runs web searches and reads web pages for
					the agent. It receives the searches the agent writes and the addresses
					it opens, whichever model you use, and these can include details from
					your messages or code. Parallel may use them to improve and train its
					own models. You can turn web access off for each project.
				</li>
				<li>
					<strong>GitHub</strong> signs you in and holds your repositories. The
					agent reads and pushes code there through our GitHub App.
				</li>
				<li>
					<strong>Resend</strong> sends our emails. When we write to you, your
					email address and the message pass through Resend.
				</li>
			</ul>
			<p>
				We do not sell your data and we do not share it for advertising. We do
				not share it with anyone else.
			</p>

			<h2>How long we keep it</h2>
			<ul>
				<li>
					Your waitlist email: until you ask us to remove it, or until we no
					longer need the waitlist, whichever comes first.
				</li>
				<li>
					Your account and your work: until you delete them. Deleting a chat
					deletes its messages and runs; deleting your account deletes all of it.
					A record that your GitHub account already received free credits, and
					in which months, is kept, holding only the numeric GitHub id.
				</li>
				<li>
					Error reports: 90 days, then deleted.
				</li>
				<li>
					Database backups: kept on our server for 14 days, so something you
					delete can remain in a backup for up to that long.
				</li>
				<li>
					Server logs: kept on our server in a few small files that are
					overwritten as new logs come in. We keep no other copy.
				</li>
			</ul>

			<h2>Your rights</h2>
			<p>
				You can ask us what we hold about you, ask us to correct it, ask us to
				delete it, and withdraw your consent at any time. Write to{" "}
				{site.contactEmail} and we will reply within 30 days. If you are not
				happy with our answer, you can also complain to your local data
				protection authority.
			</p>

			<h2>How we protect it</h2>
			<p>
				Connections to this site use HTTPS. The database cannot be reached from
				the internet and requires a password. Tokens, keys and project variables
				are encrypted before they are stored. Each run works in its own sandbox,
				which is deleted when the run ends. We keep only what is listed here.
			</p>

			<h2>Your code</h2>
			<p>
				The commitments in our <Link href="/terms">Terms of Service</Link> apply:
				we do not use your code to train models (see Parallel above for web searches), we do not keep copies of your
				repository outside the run that is working on it, and you can delete
				your account and your data. You can download your data from Settings.
			</p>

			<p>
				If you add your own model key, we store it encrypted, show only its
				last four characters, and use it only for your runs and the tests you
				ask for. Your messages, and the code and command output the agent
				reads, go to the provider or server you chose, under its own privacy
				rules. To suggest model names and prices we download a public list from
				models.dev; nothing about you is sent to it. The key is deleted when
				you remove the model or delete your account, and it is never part of
				your data export.
			</p>

			<h2>Changes</h2>
			<p>
				If we change this policy, we will update the date at the top and, for
				changes that matter, tell you by email or in the app.
			</p>

			<h2>Contact</h2>
			<p>Questions about your data: {site.contactEmail}.</p>
		</LegalPage>
	);
}
