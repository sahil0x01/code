import { Composition } from "remotion";
import { FPS, LAUNCH_DURATION, LaunchVideo } from "./LaunchVideo";

export const RemotionRoot = () => {
	return (
		<Composition
			id="LaunchVideo"
			component={LaunchVideo}
			durationInFrames={LAUNCH_DURATION}
			fps={FPS}
			width={1920}
			height={1080}
		/>
	);
};
