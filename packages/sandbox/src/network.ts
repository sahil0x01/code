/** What a restricted sandbox may reach: code hosts and package registries. */
export const DEFAULT_ALLOWED_DOMAINS = [
	"github.com",
	"*.github.com",
	"*.githubusercontent.com",
	"*.npmjs.org",
	"registry.yarnpkg.com",
	"repo.yarnpkg.com",
	"nodejs.org",
	"pypi.org",
	"files.pythonhosted.org",
	"crates.io",
	"*.crates.io",
	"static.rust-lang.org",
	"proxy.golang.org",
	"sum.golang.org",
	"go.dev",
	"dl.google.com",
	"rubygems.org",
	"*.rubygems.org",
	"repo.maven.apache.org",
	"repo1.maven.org",
	"services.gradle.org",
	"downloads.gradle.org",
	"plugins.gradle.org",
	"*.gradle.org",
	"packagist.org",
	"repo.packagist.org",
	"api.nuget.org",
	"*.nuget.org",
	"binaries.prisma.sh",
	// Container registries, for the Docker daemon in a VM.
	"docker.io",
	"registry-1.docker.io",
	"auth.docker.io",
	"production.cloudflare.docker.com",
	"production.cloudfront.docker.com",
	"docker-images-prod.6aa30f8b08e16409b46e0173d6de2f56.r2.cloudflarestorage.com",
	"ghcr.io",
	"pkg-containers.githubusercontent.com",
	"quay.io",
	"*.quay.io",
	"mcr.microsoft.com",
	"*.data.mcr.microsoft.com",
	"public.ecr.aws",
	"fonts.googleapis.com",
	"fonts.gstatic.com",
];

const DOMAIN = /^(\*\.)?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

/** A comma-separated list of domains. Throws on anything else, so a typo is noticed. */
export function parseDomains(list: string) {
	return list
		.split(",")
		.map((entry) => entry.trim().toLowerCase())
		.filter(Boolean)
		.map((entry) => {
			if (!DOMAIN.test(entry)) throw new Error(`Not a domain name: ${entry}`);
			return entry;
		});
}
