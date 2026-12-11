import { MantineProvider } from "@mantine/core";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import Home from "@/screens/home";
import Landing from "@/screens/landing";

const browserRouter = createBrowserRouter([
  {
    path: "/workspace",
    element: <Home />,
  },
  { path: "/", element: <Landing /> },
]);

export default function App() {
  return (
    <MantineProvider defaultColorScheme="dark">
      <RouterProvider router={browserRouter} />
    </MantineProvider>
  );
}
