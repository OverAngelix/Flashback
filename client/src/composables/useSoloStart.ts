import { useRouter } from "vue-router";
import type { ClientMessage } from "@server/net/protocol";
import { useAccount } from "@/account";
import { useConnection } from "@/net/connection";
import { useSettings } from "@/settings";

/** Nom du joueur seul : le pseudo du compte connecté (le serveur l'impose), celui des réglages, sinon un nom par défaut (personne d'autre ne le voit). */
const SOLO_NAME = "Toi";

/**
 * Lance une partie solo et ouvre son écran. `then` : messages à envoyer juste après la création (par
 * exemple les catégories et le lancement, pour rejouer une partie libre) ; ils partent dans l'ordre.
 */
export function useSoloStart() {
  const connection = useConnection();
  const settings = useSettings();
  const account = useAccount();
  const router = useRouter();
  return (level: string | null, then: ClientMessage[] = []) => {
    connection.createSolo(level, account.state.pseudo || settings.playerName || SOLO_NAME, 0, account.state.token ?? undefined);
    for (const message of then) connection.send(message);
    void router.push("/solo/play");
  };
}
