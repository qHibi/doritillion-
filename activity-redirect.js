// opened as a Discord Activity: go straight to the party page, keeping Discord's address details
if(new URLSearchParams(location.search).has("frame_id")) location.replace("party.html" + location.search);
