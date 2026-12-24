# Netplay deployment

The example configuration uses `game.example.com` and `/var/www/nitromafia`. Substitute your domain and installation path in `nginx.conf`, `nitromafia.service` and `renew-certificate.sh` before installing them.

- `dist/`: production Vite build and public assets.
- `bin/nitromafia-server`: static x86-64 Linux musl executable, including RocketSim/Bullet.
- `/var/lib/nitromafia/players.json`: persistent guest sessions, usernames and match statistics. Systemd creates this writable state directory; keep it across releases and back it up separately. Never serve it as a public asset.
- `/etc/systemd/system/nitromafia.service`: runs as the dedicated `nitromafia` user, starts at boot and restarts on failure.
- `/etc/nginx/sites-enabled/700-nitromafia`: HTTPS reverse proxy to the Rust HTTP server at `127.0.0.1:4434`.
- `/etc/letsencrypt/renewal-hooks/deploy/nitromafia`: reloads the certificate into the server and nginx after renewal.

Install a trusted certificate for your domain and set the certificate paths in the nginx and systemd configuration. Systemd passes the certificate and key to the unprivileged server using `LoadCredential`. Keep private keys in your certificate store.

WebTransport uses QUIC directly on UDP 4433, advertised as `https://game.example.com:4433/play`. Nginx handles the site, assets, health check and connection discovery over HTTPS. Route UDP 4433 directly to the netplay server. The server's IPv6 wildcard socket also accepts IPv4.

For the static server build, install Zig and Rust with the musl target. From the application directory:

```sh
npm ci
npm run setup
rustup target add x86_64-unknown-linux-musl
scripts/build-server-musl.sh
npm run build
```

The build uses Zig's musl libc++ and linker, avoids host-specific CPU instructions and mixed-toolchain C++ LTO, and produces a static executable without a glibc or shared C++ runtime dependency. The server accepts `--assets PATH`; it does not depend on the source checkout's compile-time location.

After provisioning the service, set the destination for `npm run deploy`. The deploy script verifies SSH access and stages the release before activation. The `--dry-run` flag runs the checks without uploading.

```sh
NITRO_DEPLOY_HOST=deploy@game.example.com \
NITRO_DEPLOY_DESTINATION=/var/www/nitromafia \
NITRO_DEPLOY_PUBLIC_URL=https://game.example.com \
npm run deploy -- --dry-run
```

After deploying, verify service health:

```sh
sudo systemctl status nitromafia
curl -f https://game.example.com/health
curl -f https://game.example.com/api/multiplayer
sudo journalctl -u nitromafia -n 30
```

Validate nginx changes with `sudo nginx -t` before reloading.
