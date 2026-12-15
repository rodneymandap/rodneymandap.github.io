# Devcontainer Configuration for GitHub Codespaces

This directory contains the configuration for GitHub Codespaces and VS Code Remote Containers development environment.

## What's Included

### Base Image
- **Node.js 22** with TypeScript support (using Microsoft's official devcontainer image)
- **Docker-in-Docker** for the local Supabase stack
- Pre-configured for Next.js development

### VS Code Extensions
The following extensions are automatically installed:
- **ESLint** - JavaScript/TypeScript linting
- **Prettier** - Code formatting
- **Tailwind CSS IntelliSense** - Tailwind CSS class name completion
- **TypeScript** - Enhanced TypeScript support
- **npm IntelliSense** - npm package auto-completion
- **Path IntelliSense** - File path auto-completion
- **Auto Rename Tag** - Automatically rename paired HTML/JSX tags
- **Auto Close Tag** - Automatically close HTML/JSX tags
- **Better Comments** - Improved comment highlighting
- **Code Spell Checker** - Spell checking for code

### Ports
- **Port 3000**: Development server (automatically forwarded and notified)
- **Port 5000**: Production server (forwarded but no notification)
- **Port 54321**: Local Supabase API
- **Port 54323**: Local Supabase Studio

### Automatic Setup
When you open this project in a Codespace or VS Code Remote Container:
1. Dependencies are automatically installed via `yarn install`
2. The environment is ready for immediate development

## Usage

### Starting Development Server
```bash
yarn dev
```
The development server will be available at `http://localhost:3000`

### Local budget tracker

Run `yarn supabase:start`, then `yarn budget:local`, before `yarn dev`.
The local-only sign-in and port-forwarding details are in the root README.

### GitHub Copilot app

Install Node.js 22.12 or newer, Yarn, and Docker, then review and accept the
repository configuration in the Copilot app. Choose **Run in devcontainer**
from the play button. The first run builds the devcontainer and installs its
dependencies; the site opens at `http://localhost:3001`. Port 3001 must be
available. The app's session-create setup installs the host-side CLI; for an
existing session, run `yarn install --frozen-lockfile` first.

The dev server runs in the container; the Copilot agent remains on the host.
Play also starts or reuses local Supabase, applies pending migrations, and
prepares the local budget user. Open `/budget` and sign in using the
[local development credentials](../README.md#local-budget-development).
Auth and budget API requests are proxied through port 3001; no separate
Supabase port forwarding is required. Existing environment files are not
modified, and this run uses local Supabase rather than a cloud project.

Stopping the run stops the Next.js server; the devcontainer and Supabase
services remain available for reuse. Local data may be lost when the
devcontainer is rebuilt or removed. Local Supabase uses public default
development keys and credentials: do not expose the services publicly or use
them for production. If an older container was created before this
configuration, rebuild it with your devcontainer tool so the port and isolated
dependency volumes apply.

### Building for Production
```bash
yarn build
```

### Running Tests
```bash
yarn test
```

### Linting
```bash
yarn lint
```

### VS Code Tasks
You can also use VS Code tasks (Terminal > Run Task...):
- Install Dependencies
- Start Development Server
- Build Production
- Start Production Server
- Run Tests
- Run Linter

## Local Development with Remote Containers

If you're using VS Code with the Remote Containers extension:
1. Open the project folder in VS Code
2. Press `F1` and select "Remote-Containers: Reopen in Container"
3. Wait for the container to build and start
4. Start developing!

## GitHub Codespaces

To use this with GitHub Codespaces:
1. Navigate to the repository on GitHub
2. Click the "Code" button
3. Select "Open with Codespaces"
4. Click "New codespace"
5. Wait for the environment to set up
6. Start developing!
