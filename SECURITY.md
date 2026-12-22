# Security

## Report a problem

Please don't open a public issue. Use
[Report a vulnerability](https://github.com/shawnfrostdev/Hollow/security/advisories/new)
on GitHub, which only the owner can see. Include the steps to reproduce it.

Only the latest version gets fixes. Installed copies update themselves.

## How Hollow protects your Mac

- The API listens on `127.0.0.1` only, so other devices can't reach it.
- It accepts links from YouTube, Instagram and Pinterest, and refuses the rest.
- Cookie files stay on your Mac. They are left out of the setup file, the Docker
  image and Git.
- Every update is signed. Your copy checks the signature before it installs
  anything, so access to the GitHub account alone isn't enough to send you an
  update. The first install has no earlier copy to check it, so it relies on
  GitHub and HTTPS.
