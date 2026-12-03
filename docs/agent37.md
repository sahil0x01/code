# Agent37 sandboxes

Written from Agent37's documentation (read 2026-11-28). **Not yet tried against the real service.**

## Set up

1. Create an API key in Agent37 and add a little balance. A sandbox needs one day of running cost in it.
2. Build both images in your workspace, from the repository root:

```bash
AGENT37_API_KEY=sk_live_... pnpm --filter @prefill/sandbox agent37:templates
```

3. In the worker's environment set `SANDBOX_DRIVER=agent37` and `AGENT37_API_KEY`. Run the build again
   after editing a Dockerfile. A worker that cannot read the Dockerfiles needs `AGENT37_TEMPLATE` and
   `AGENT37_BROWSER_TEMPLATE`, set to the names the build printed.

## How it works

- Every sandbox is a **VM** by default (`AGENT37_INSTANCE_TYPE=vm`), the smallest shape: 2 vCPU, 4 GB and 12 GB
  disk. Only a VM can run a Docker daemon; the `default` type cannot. A VM costs 2.5 times as much (about
  $12.08 a month for this shape against $5.48, roughly $0.0165 an hour against $0.0075) and takes longer to
  start. The type is fixed when a sandbox is made. Set `AGENT37_INSTANCE_TYPE=default` for the cheaper sandbox
  without Docker; `performance` (4 times) is also accepted.
- Both images contain Docker Engine, Compose and buildx. After creating a VM the driver starts `dockerd` as
  root with its data in `/home/node/docker`, on the billed disk as Agent37 asks, and waits for it. The user
  `node` is in the `docker` group. If the daemon does not start the sandbox is still handed over, and the agent
  finds out with `docker info`. Locally (the Docker driver) there is no daemon, so the agent has the client only.
- Containers share the VM's 4 GB, so a database next to an app and a build is tight.
- The network is restricted by default (see sandbox-network.md). Agent37 allows listed domains on HTTPS only.
  The list includes Docker Hub, GitHub, Quay, Microsoft and AWS public registries so containers can be pulled.
- Commands and files go through the exec endpoint, which takes no working directory, variables or input of
  its own, so the driver writes them into the command. Project variables therefore travel in the request
  body. A command ends after at most 14 minutes.
- A sandbox is deleted when its run ends. It sleeps after 5 idle minutes, and the 10-minute cleanup task
  deletes any older than 45 minutes. Sandboxes you create yourself are left alone.

## Check on the first live run

1. Both images build, and commands run as the `node` user.
2. A run clones, installs, tests and pushes, with the network restricted.
3. A screen recording is made and uploaded.
4. Stop ends a long command, and the sandbox disappears from the Agent37 dashboard.
5. The speed of a real build compared with Docker, and the charge compared with the saved cost.
6. Whether the sandbox list is paginated: the cleanup reads only the first answer.
7. **VM runs (not tried against the service yet; the image was tested locally with a privileged container):**
   a VM is created from our template with `"type": "vm"`; the exec call accepts `"user": "root"`;
   `dockerd` starts and `docker info` answers within a minute; Postgres, Redis and a Compose file pull and run
   through the restricted network (if a pull is refused, a registry host is missing from the list); the time to
   create a VM; the charge compared with the figure in `apps/worker/src/deps.ts`.
