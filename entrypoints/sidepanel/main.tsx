import { App as AntdApp } from "antd";
import React from "react";
import ReactDOM from "react-dom/client";
import { i18n } from "#imports";
import MainLayout from "@/entrypoints/popup/src/component/main-layout";
import "../popup/styles.scss";
import "./sidepanel.scss";

document.title = i18n.t("extName");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AntdApp>
      <MainLayout variant="sidepanel" />
    </AntdApp>
  </React.StrictMode>,
);
