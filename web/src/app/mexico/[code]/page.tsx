import { Suspense } from "react";
import { MexicoPageShell } from "@/components/mexico/MexicoPageShell";
import { StateNotFound } from "@/components/mexico/StateNotFound";
import { StateScreen } from "@/components/mexico/StateScreen";
import { Progress } from "@/components/ui/controls";
import { isStateCode, STATE_CODES, type StateOutline } from "@/lib/mexico-states";

export function generateStaticParams() {
  return STATE_CODES.map((code) => ({ code }));
}

export default function StatePage({ params }: PageProps<"/mexico/[code]">) {
  return (
    <Suspense fallback={<MexicoPageShell back={{ href: "/mexico", label: "All states" }}><Progress label="Loading stations…" /></MexicoPageShell>}>
      <StateStationsPage params={params} />
    </Suspense>
  );
}

async function StateStationsPage({ params }: Pick<PageProps<"/mexico/[code]">, "params">) {
  const { code } = await params;
  // The response has already started streaming here, so notFound() could no longer change its status.
  if (!isStateCode(code)) return <StateNotFound />;
  // Read on the server so the browser receives only this state's outline.
  const { default: outline }: { default: StateOutline } = await import(`@/data/mexico-map/${code}.json`);
  return <StateScreen code={code} outline={outline} />;
}
