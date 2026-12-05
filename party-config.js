// Where the party page looks for the Doritillion server (github.com/qHibi/Doritillion-Server),
// in this order. If Render gave your service a different address, change the second line;
// the https:// address Render shows you works too.
const PARTY_SERVERS = [
  "ws://localhost:3000/ws",                     // the server running on this computer
  "wss://doritillion-server.onrender.com/ws"    // the server on Render
];
