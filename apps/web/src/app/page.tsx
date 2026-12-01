import { Faq } from "@/components/landing/faq";
import { Feedback } from "@/components/landing/feedback";
import { Footer } from "@/components/landing/footer";
import { GoodToKnow } from "@/components/landing/good-to-know";
import { FullRun } from "@/components/landing/full-run";
import { Header } from "@/components/landing/header";
import { Hero } from "@/components/landing/hero";
import { HowItWorks } from "@/components/landing/how-it-works";
import { OpenSource } from "@/components/landing/open-source";
import { Pricing } from "@/components/landing/pricing";
import { Waitlist } from "@/components/landing/waitlist";

export default function Home() {
	return (
		<>
			<Header />
			<main>
				<Hero />
				<GoodToKnow />
				<FullRun />
				<HowItWorks />
				<Pricing />
				<OpenSource />
				<Feedback />
				<Faq />
				<Waitlist />
			</main>
			<Footer />
		</>
	);
}
