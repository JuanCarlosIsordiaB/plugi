import { Suspense } from "react";
import { HomeScreen } from "@/components/home/HomeScreen";
import { HomeFallback } from "@/components/home/HomeFallback";

export default function Home() {
  return (
    <>
      <title>Plugi</title>
      <Suspense fallback={<HomeFallback />}>
        <HomeScreen />
      </Suspense>
    </>
  );
}
