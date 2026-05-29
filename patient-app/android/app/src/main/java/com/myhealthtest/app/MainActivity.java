package com.myhealthtest.app;

import android.os.Bundle;
import android.webkit.WebView;
import android.graphics.Color;
import android.graphics.PixelFormat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    getWindow().setFormat(PixelFormat.TRANSLUCENT);
    super.onCreate(savedInstanceState);
    WebView webView = getBridge().getWebView();
    webView.setBackgroundColor(0x00000000);
    webView.setLayerType(WebView.LAYER_TYPE_HARDWARE, null);
  }

  @Override
  public void onResume() {
    super.onResume();
    getBridge().getWebView().setBackgroundColor(0x00000000);
  }
}