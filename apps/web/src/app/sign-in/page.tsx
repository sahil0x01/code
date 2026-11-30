import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { getSession } from "@/server/session";
import { SignInButton } from "./sign-in-button";
import Link from "next/link";
import { PixelLoader } from "@/components/ui/loading";

export const metadata = { title: "Sign in" };

async function RedirectIfSignedIn() {
	const session = await getSession();
	if (session) redirect("/dashboard");
	return null;
}

const MESSAGES: Record<string, string> = {
	not_invited:
		"Prefill Code is invite-only for now, and this GitHub account is not on the list. Join the waitlist and we will let you know when you can sign in.",
};

async function SignInError({ searchParams }: { searchParams: PageProps<"/sign-in">["searchParams"] }) {
	const { error } = await searchParams;
	if (typeof error !== "string") return null;
	return (
		<p role="alert" className="text-sm text-red">
			{MESSAGES[error] ?? "Sign-in did not work. Try again in a minute."}{" "}
			{error === "not_invited" && (
				<Link href="/#waitlist" className="underline hover:text-foreground">
					Join the waitlist
				</Link>
			)}
		</p>
	);
}

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
	return (
		<main className="flex min-h-dvh flex-col items-center justify-center gap-8 px-4">
			<Suspense fallback={<PixelLoader label="Loading" />}>
				<RedirectIfSignedIn />
			</Suspense>
			<Logo />

			<section className="pixel flex w-full max-w-sm flex-col gap-5 bg-surface p-6">
				<h1 className="text-xl font-semibold">Sign in to Prefill Code</h1>
				<p className="text-sm text-muted">
					We use GitHub to sign you in. We read your name, email and avatar. We
					do not get access to your repositories until you connect them later.
				</p>
				<Suspense fallback={null}>
					<SignInError searchParams={searchParams} />
				</Suspense>
				<SignInButton />
				<p className="text-xs text-muted">
					Read our{" "}
					<Link href="/privacy" className="underline hover:text-foreground">
						Privacy Policy
					</Link>
					.
				</p>
			</section>
		</main>
	);
}
