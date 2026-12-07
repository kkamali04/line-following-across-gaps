`timescale 1ns/1ps
module tb_lf_score_core;
    reg clk=0; always #5 clk=~clk;
    reg reset=1,start=0,sample_valid=0;
    reg [31:0] input_id=0,effort0=0,effort1=0,effort2=0;
    reg signed [15:0] lateral0=0,lateral1=0,lateral2=0;
    wire sample_ready,done,busy;
    wire [31:0] result_id;
    wire [63:0] score0,score1,score2;
    wire [1:0] winner;
    lf_score_core dut(.*);
    reg [7:0] record_bytes[0:399];
    integer fi,fo,nread,n=0,i,j,stall;
    string input_path,output_path;
    reg [255:0] last_result;
    function automatic [31:0] le32(input integer off);
        le32={record_bytes[off+3],record_bytes[off+2],record_bytes[off+1],record_bytes[off]};
    endfunction
    function automatic [15:0] le16(input integer off);
        le16={record_bytes[off+1],record_bytes[off]};
    endfunction
    task automatic write32(input [31:0] v);
        integer b; begin for(b=0;b<4;b=b+1) $fwrite(fo,"%c",(v>>(b*8))&8'hff); end
    endtask
    task automatic write64(input [63:0] v);
        integer b; begin for(b=0;b<8;b=b+1) $fwrite(fo,"%c",(v>>(b*8))&8'hff); end
    endtask
    initial begin
        if(!$value$plusargs("INPUT=%s",input_path)) input_path="input.bin";
        if(!$value$plusargs("OUTPUT=%s",output_path)) output_path="actual.bin";
        fi=$fopen(input_path,"rb"); fo=$fopen(output_path,"wb");
        if(!fi || !fo) $fatal(1,"cannot open vector files");
        repeat(2) @(negedge clk); reset=0;
        // Reset in flight must discard partial work and clear readiness.
        start=1; @(negedge clk); start=0; sample_valid=1;
        repeat(3) @(negedge clk); reset=1;
        @(negedge clk);
        if(busy || done || sample_ready) $fatal(1,"reset failed");
        reset=0; sample_valid=0;
        nread=$fread(record_bytes,fi);
        while(nread != 0) begin
            if(nread != 400) $fatal(1,"partial input record");
            if(busy || sample_ready || done) $fatal(1,"not idle before start");
            input_id=le32(0); effort0=le32(4); effort1=le32(8); effort2=le32(12); start=1;
            @(negedge clk); start=0;
            if(!busy || !sample_ready) $fatal(1,"start not accepted");
            for(i=0;i<64;i=i+1) begin
                // Deterministic bubbles exercise sample_valid backpressure.
                sample_valid=0;
                stall=(i+n)%3;
                repeat(stall) begin
                    @(negedge clk);
                    if(done || !busy) $fatal(1,"completed during bubble");
                end
                lateral0=le16(16+2*i); lateral1=le16(144+2*i); lateral2=le16(272+2*i);
                sample_valid=1;
                // A start while busy must neither replace id nor restart accumulation.
                if(i==20) begin start=1; input_id=32'hdeadbeef; end
                @(negedge clk); start=0;
                if(i<63 && (done || !busy)) $fatal(1,"early completion");
            end
            // After sample 64 the core drains two stages, accepting no extra samples.
            if(done || !busy || sample_ready) $fatal(1,"invalid pipeline drain state");
            sample_valid=1;
            lateral0=16'h7fff; lateral1=16'h8000; lateral2=16'h7fff;
            for(j=0;j<2;j=j+1) begin
                @(negedge clk);
                if(j==0 && (done || !busy || sample_ready)) $fatal(1,"early drain completion");
            end
            sample_valid=0;
            if(!done || busy || sample_ready) $fatal(1,"missing final completion");
            if(result_id!==le32(0)) $fatal(1,"ID mismatch");
            write32(result_id); write32({30'b0,winner});
            write64(score0); write64(score1); write64(score2);
            last_result={result_id,30'b0,winner,score0,score1,score2};
            repeat(2) begin
                @(negedge clk);
                if(done || busy || sample_ready) $fatal(1,"done must pulse once");
                if(last_result!=={result_id,30'b0,winner,score0,score1,score2}) $fatal(1,"unstable result");
            end
            n=n+1; nread=$fread(record_bytes,fi);
        end
        $fclose(fi); $fclose(fo);
        $display("RTL completed %0d records; reset, stalls, busy-start and output stability checked",n);
        $finish;
    end
    initial begin #10000000; $fatal(1,"watchdog"); end
endmodule
