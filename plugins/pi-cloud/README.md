# Carthagent Cloud for Pi

Carthagent Cloud model access for stock Pi. The extension registers a Carthagent Cloud provider, connects with device authorization, and discovers the current managed models.

## Install

```sh
pi install npm:@carthagent/pi-cloud
```

Restart Pi, run `/login`, and choose **Carthagent Cloud**. Approve the device code in the browser after checking that the access is **Cloud models**. Then run `/model` and choose a Carthagent Cloud model. Pi may show a transient “no default model configured” message until one is selected.

For a local or development API, set `CARTHAGENT_CLOUD_URL` before starting Pi. HTTP is accepted only for loopback development APIs.

Carthagent Cloud is a paid hosted model service. Voyages rewards are separate; this package does not count rewards or send coding activity.
