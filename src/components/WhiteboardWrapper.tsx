"use client";

import dynamic from "next/dynamic";

const WhiteboardNoSSR = dynamic(() => import("./Whiteboard"), {
  ssr: false,
  loading: () => <div>Loading...</div>,
});

const WhiteboardWrapper = () => {
  return (
    <div className="w-full h-screen">
      <WhiteboardNoSSR />
    </div>
  );
};

export default WhiteboardWrapper;
