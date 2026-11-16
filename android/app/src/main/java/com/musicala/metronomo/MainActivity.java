package com.musicala.metronomo;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MetroNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
