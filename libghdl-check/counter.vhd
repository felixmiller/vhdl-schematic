library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity counter is
  generic (width : natural := 8);
  port (clk, rst, en : in std_logic;
        q : out std_logic_vector(width - 1 downto 0);
        wrap : out std_logic);
end entity;

architecture rtl of counter is
  signal cnt : unsigned(width - 1 downto 0);
begin
  process (clk)
  begin
    if rising_edge(clk) then
      if rst = '1' then
        cnt <= to_unsigned(5, width);
      elsif en = '1' then
        cnt <= cnt + 1;
      end if;
    end if;
  end process;
  q <= std_logic_vector(cnt);
  wrap <= '1' when cnt = (cnt'range => '1') else '0';
end architecture;
