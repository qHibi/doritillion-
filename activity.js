// Runs when the page is opened as a Discord Activity (Discord adds ?frame_id=... to the address).
// Inside the Activity the page may only talk to its own address, so everything goes through Discord's
// proxy: the URL mappings in the developer portal turn /.proxy/server/... into the Doritillion server.
const ACTIVITY = (() => {
  const query = new URLSearchParams(location.search);
  const on = query.has("frame_id") && query.has("instance_id");
  const activity = {on, instance: query.get("instance_id") || "", name: "", ready: Promise.resolve(), proxy: "/.proxy/server"};
  if(!on) return activity;
  document.documentElement.classList.add("activity");
  if(query.get("platform") === "mobile") document.documentElement.classList.add("mobile");   // Discord draws its own bar on top
  activity.ready = (async () => {
    try{
      if(typeof DISCORD_CLIENT_ID === "undefined" || !DISCORD_CLIENT_ID) throw new Error("no client id");
      await new Promise((done, fail) => {
        const script = document.createElement("script");
        script.src = "vendor/discord-sdk.js";
        script.onload = done;
        script.onerror = fail;
        document.head.append(script);
      });
      const sdk = new DiscordSDK(DISCORD_CLIENT_ID);
      await sdk.ready();
      const {code} = await sdk.commands.authorize({client_id:DISCORD_CLIENT_ID, response_type:"code", state:"", prompt:"none", scope:["identify"]});
      const reply = await fetch(`${activity.proxy}/token`, {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({code})});
      if(!reply.ok) throw new Error("token");
      const {access_token, session} = await reply.json();
      activity.session = session || "";           // the leaderboard login, so wins in the Activity count too
      const auth = await sdk.commands.authenticate({access_token});
      activity.name = String(auth.user.global_name || auth.user.username || "").trim();
      const user = auth.user;
      // the avatar is only a path on Discord's image server; players without one get Discord's default picture
      activity.avatar = user.avatar ? `avatars/${user.id}/${user.avatar}` : `embed/avatars/${Number((BigInt(user.id) >> 22n) % 6n)}`;
      activity.sdk = sdk;
    }catch(error){
      console.warn("Discord sign-in unavailable, joining as a guest:", error.message);
    }
    activity.name = (activity.name || "Guest " + Math.floor(Math.random() * 900 + 100)).slice(0, 14);
    return activity;
  })();
  return activity;
})();
